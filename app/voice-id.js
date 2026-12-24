// Knows the owner's voice. The person reads a few lines once; only numbers
// that describe the voice are kept, encrypted on this computer. While this is
// on, anything that can't be checked counts as somebody else.
const fs = require("node:fs");
const path = require("node:path");
const { move } = require("./download");

const lines = [
  "Hey Potato, open YouTube and play some music.",
  "Hey Potato, what is on my screen right now?",
  "Hey Potato, open Settings and turn on Bluetooth.",
  "Hey Potato, scroll down and read this page to me.",
  "Hey Potato, close this window and take a screenshot.",
];
// The native engine can't read inside the app archive.
const modelPath = path
  .join(__dirname, "../assets/voice/speaker.onnx")
  .replace("app.asar" + path.sep, "app.asar.unpacked" + path.sep);

const unit = (v) => {
  const length = Math.hypot(...v);
  return length ? v.map((x) => x / length) : v;
};
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const mean = (prints) =>
  unit(prints[0].map((_, i) => prints.reduce((sum, p) => sum + p[i], 0)));

// Measured on recordings of 22 people: these let in about 1 in 200 clips of
// somebody else. A short clip says less about a voice, so it scores lower.
function needed(seconds) {
  if (seconds < 1) return 0.4;
  return seconds < 1.6 ? 0.42 : 0.45;
}
const least = 0.3;

// Keep the speech and drop the silence around it.
function speechOnly(pcm, rate) {
  const size = Math.round(rate / 50);
  const blocks = Math.floor(pcm.length / size);
  const levels = [];
  for (let i = 0; i < blocks; i++) {
    let power = 0;
    for (let j = i * size; j < (i + 1) * size; j++) power += pcm[j] ** 2;
    levels.push(Math.sqrt(power / size));
  }
  const loudest = [...levels].sort((a, b) => a - b)[Math.floor(blocks * 0.95)];
  const floor = Math.max(100, (loudest || 0) * 0.12);
  const voiced = levels.map((level) => level > floor);
  const keep = voiced.map((_, i) =>
    voiced.slice(Math.max(0, i - 3), i + 4).some(Boolean),
  );
  const samples = new Float32Array(keep.filter(Boolean).length * size);
  let at = 0;
  for (let i = 0; i < blocks; i++)
    if (keep[i])
      for (let j = i * size; j < (i + 1) * size; j++)
        samples[at++] = pcm[j] / 32768;
  return { samples, seconds: voiced.filter(Boolean).length / 50 };
}

// PCM16 from the wave file Windows speech hands over, or null.
function readWave(base64) {
  if (typeof base64 !== "string" || !base64) return null;
  const data = Buffer.from(base64, "base64");
  if (data.length < 44 || data.toString("latin1", 0, 4) !== "RIFF") return null;
  let rate;
  for (let at = 12; at + 8 <= data.length;) {
    const name = data.toString("latin1", at, at + 4);
    const size = data.readUInt32LE(at + 4);
    const body = at + 8;
    if (name === "fmt ") {
      if (size < 16 || body + 16 > data.length) return null;
      const plain =
        data.readUInt16LE(body) === 1 &&
        data.readUInt16LE(body + 2) === 1 &&
        data.readUInt16LE(body + 14) === 16;
      if (!plain) return null;
      rate = data.readUInt32LE(body + 4);
    } else if (name === "data") {
      if (!rate) return null;
      return { pcm: toPcm(data.subarray(body, body + size)), rate };
    }
    at = body + size + (size % 2);
  }
  return null;
}
function toPcm(bytes) {
  const pcm = new Int16Array(bytes.length >> 1);
  for (let i = 0; i < pcm.length; i++) pcm[i] = bytes.readInt16LE(i * 2);
  return pcm;
}

class VoiceId {
  constructor({ file, vault, supported = true, embed }) {
    this.file = file;
    this.vault = vault;
    this.supported = supported;
    if (embed) this.embed = embed;
    this.saved = { on: false, prints: [] };
    this.draft = null;
    this.waiting = new Map();
    this.next = 0;
    if (supported) this.load();
  }
  load() {
    let data;
    try {
      data = fs.readFileSync(this.file);
    } catch (error) {
      // No file means nobody has set this up. Any other trouble must not
      // quietly let everybody in.
      if (error.code !== "ENOENT") this.broken = true;
      return;
    }
    try {
      const saved = JSON.parse(this.vault.decryptString(data));
      const good =
        Array.isArray(saved.prints) &&
        saved.prints.every((p) => p.length && p.every(Number.isFinite));
      if (!good) throw Error("Unreadable voiceprint");
      this.saved = saved;
    } catch {
      this.broken = true;
    }
  }
  save(saved) {
    if (!this.vault.isEncryptionAvailable())
      throw Error("Windows can’t encrypt your voiceprint, so it wasn’t saved.");
    const temporary = this.file + ".new";
    fs.writeFileSync(
      temporary,
      this.vault.encryptString(JSON.stringify(saved)),
    );
    move(temporary, this.file);
    this.saved = saved;
    this.broken = false;
    this.changed?.();
  }
  get enrolled() {
    return this.saved.prints.length > 0;
  }
  // Whether only the owner may speak to Potato.
  get on() {
    return (
      this.supported && (!!this.broken || (this.saved.on && this.enrolled))
    );
  }
  state() {
    return {
      supported: this.supported,
      enrolled: this.enrolled,
      on: this.on,
      broken: !!this.broken,
      // Ask once after setup, and not again after “Not now”.
      offer: this.supported && !this.enrolled && !this.saved.skipped,
      lines,
    };
  }
  skip() {
    if (!this.enrolled) this.save({ on: false, prints: [], skipped: true });
  }
  set(on) {
    if (this.enrolled) this.save({ ...this.saved, on });
    else if (!on) this.forget();
  }
  forget() {
    fs.rmSync(this.file, { force: true });
    this.broken = false;
    this.saved = { on: false, prints: [], skipped: true };
    try {
      this.save(this.saved);
    } catch {}
  }

  embed(samples, rate) {
    if (!this.worker) {
      const { Worker } = require("node:worker_threads");
      const worker = (this.worker = new Worker(
        require.resolve("./voice-worker"),
        { workerData: { model: modelPath } },
      ));
      const failed = (error) => {
        if (this.worker !== worker) return;
        this.worker = null;
        for (const { reject } of this.waiting.values()) reject(error);
        this.waiting.clear();
      };
      worker.on("message", ({ id, print, error }) => {
        const job = this.waiting.get(id);
        this.waiting.delete(id);
        if (error) job?.reject(Error(error));
        else job?.resolve(print);
      });
      worker.on("error", failed);
      worker.on("exit", () => failed(Error("Voice check stopped")));
      worker.unref();
    }
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage({ id, samples, rate });
    });
  }
  async print(pcm, rate) {
    const { samples, seconds } = speechOnly(pcm, rate);
    if (seconds < 0.25) return { seconds };
    return { seconds, print: unit(await this.embed(samples, rate)) };
  }
  // `slack` only makes up for a harder moment, never below `least`.
  async matches(pcm, rate, slack = 0) {
    if (!this.on) return true;
    if (!this.enrolled) return false;
    try {
      const { print, seconds } = await this.print(pcm, rate);
      if (!print) return false;
      const score = dot(mean(this.saved.prints), print);
      return score >= Math.max(least, needed(seconds) - slack);
    } catch {
      return false;
    }
  }
  // Speech that Windows recognized, as a wave file.
  async hears(clip, slack = 0) {
    if (!this.on) return true;
    const heard = readWave(clip);
    return !!heard && this.matches(heard.pcm, heard.rate, slack);
  }

  /* Learning the voice */
  begin() {
    this.draft = [];
  }
  cancel() {
    this.draft = null;
  }
  // Returns what went wrong, or nothing when the line was good.
  async learn(pcm, rate) {
    const { draft } = this;
    if (!draft) return "Start again.";
    const { print, seconds } = await this.print(pcm, rate);
    if (this.draft !== draft) return "Start again.";
    if (!print || seconds < 1)
      return "That was too short. Read the whole line.";
    if (draft.length && dot(mean(draft), print) < 0.4)
      return "That sounded different. Read it again in your normal voice, somewhere quiet.";
    draft.push(print);
    if (draft.length < lines.length) return;
    this.draft = null;
    this.save({ on: true, prints: draft });
  }
  // “Hey Potato” comes through another path than the lines that were read.
  // Once it matches, it becomes part of what Potato knows.
  async confirm(clip) {
    const heard = readWave(clip);
    if (!heard || !this.enrolled) return false;
    const { print } = await this.print(heard.pcm, heard.rate);
    if (!print || dot(mean(this.saved.prints), print) < 0.35) return false;
    this.save({ ...this.saved, prints: [...this.saved.prints, print] });
    return true;
  }
}
module.exports = { VoiceId, lines, speechOnly, readWave, toPcm, needed };
