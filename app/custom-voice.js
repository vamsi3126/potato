// The custom output voice: Potato answers in a voice copied from a clip. The
// clip, the copying and the speaking all stay on this computer. Only the
// model is downloaded, once, when somebody asks for this voice.
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const { download, move } = require("./download");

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

const rate = 24000;
const shortest = 20;
const longest = 60;
const name = "sherpa-onnx-pocket-tts-int8-2026-01-26";
const archive = {
  url:
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/" +
    name +
    ".tar.bz2",
  size: 98337865,
  digest: "f4da7c7bd465f7b91e89191487fe90504396a51d6f0bcf94d0787633e2657293",
};
// What the engine calls each file, its name, and its size once unpacked.
const parts = {
  lmFlow: ["lm_flow.int8.onnx", 9962530],
  lmMain: ["lm_main.int8.onnx", 76341079],
  encoder: ["encoder.onnx", 72713165],
  decoder: ["decoder.int8.onnx", 22693618],
  textConditioner: ["text_conditioner.onnx", 16388343],
  vocabJson: ["vocab.json", 69478],
  tokenScoresJson: ["token_scores.json", 123616],
};
const probe = "The quick brown fox jumps over the lazy dog near the river.";
const greeting = "Hi, I am Potato. This is how I will sound from now on.";

const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const unit = (v) => {
  const length = Math.hypot(...v) || 1;
  return Array.from(v, (x) => x / length);
};
const toPcm16 = (samples) =>
  Int16Array.from(samples, (x) =>
    Math.round(Math.max(-1, Math.min(1, x)) * 32767),
  );
const toFloat = (pcm) => Float32Array.from(pcm, (x) => x / 32768);

// Short pieces, so the first words are heard while the rest is prepared.
function sentences(text) {
  const plain = String(text)
    .replace(/https?:\/\/\S+/g, "the link")
    .replace(/[*_#`>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
  return (plain.match(/[^.!?]+(?:[.!?]+(?=\s|$)|[.!?]+|$)/g) || [])
    .flatMap((s) => s.match(/.{1,200}(?:\s|$)|.{1,200}/g) || [])
    .map((s) => s.trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
}

class CustomVoice {
  constructor({ folder, file, vault, supported = true, embed, worker }) {
    Object.assign(this, { folder, file, vault, supported, embed });
    if (worker) this.start = worker;
    this.clip = null;
    this.draft = null;
    this.progress = null;
    this.speech = 0;
    this.waiting = new Map();
    this.next = 0;
    if (supported) this.load();
  }
  load() {
    try {
      const saved = this.vault.decryptString(fs.readFileSync(this.file));
      const bytes = Buffer.from(saved, "base64");
      const pcm = new Int16Array(bytes.length >> 1);
      for (let i = 0; i < pcm.length; i++) pcm[i] = bytes.readInt16LE(i * 2);
      if (pcm.length >= rate) this.clip = toFloat(pcm);
    } catch {
      // Without a clip Potato uses its normal voice.
    }
  }
  partPath(part) {
    return path.join(this.folder, parts[part][0]);
  }
  get installed() {
    return Object.entries(parts).every(([part, [, size]]) => {
      try {
        return fs.statSync(this.partPath(part)).size === size;
      } catch {
        return false;
      }
    });
  }
  get ready() {
    return this.supported && !!this.clip && this.installed;
  }
  state() {
    return {
      supported: this.supported,
      installed: this.supported && this.installed,
      saved: !!this.clip,
      progress: this.progress,
      megabytes: Math.round(archive.size / 1e6),
      shortest,
    };
  }

  /* The model */
  install(progress) {
    return (this.installing ??= this.fetch(progress).finally(() => {
      this.installing = this.stopping = null;
      this.progress = null;
    }));
  }
  async fetch(progress) {
    if (this.installed) return;
    this.stopping = new AbortController();
    const { signal } = this.stopping;
    const packed = path.join(this.folder, name + ".tar.bz2");
    let shown = -1;
    await download(archive, packed, {
      signal,
      progress: (have, size) => {
        const percent = Math.floor((have / size) * 100);
        if (percent === shown) return;
        this.progress = shown = percent;
        progress?.(percent);
      },
    });
    // Windows brings its own tar. Only the files listed above come out.
    await promisify(execFile)(
      path.join(process.env.SystemRoot, "System32/tar.exe"),
      [
        "-xjf",
        packed,
        "-C",
        this.folder,
        "--strip-components=1",
        ...Object.values(parts).map(([file]) => name + "/" + file),
      ],
      { windowsHide: true, signal },
    );
    fs.rmSync(packed, { force: true });
    if (!this.installed) throw Error("The voice model is damaged. Try again.");
  }

  /* Speaking */
  start() {
    const { Worker } = require("node:worker_threads");
    return new Worker(require.resolve("./custom-worker"), {
      workerData: {
        files: Object.fromEntries(
          Object.keys(parts).map((part) => [part, this.partPath(part)]),
        ),
        threads: Math.max(1, Math.min(4, os.cpus().length >> 1)),
      },
    });
  }
  close() {
    clearTimeout(this.idle);
    const { worker } = this;
    this.worker = null;
    for (const { reject } of this.waiting.values())
      reject(Error("Voice stopped"));
    this.waiting.clear();
    worker?.terminate();
  }
  // The model needs a few hundred megabytes, so it isn't kept around unused.
  rest() {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => !this.waiting.size && this.close(), 600000);
    this.idle.unref?.();
  }
  generate(text, clip) {
    if (!this.worker) {
      const worker = (this.worker = this.start());
      const failed = () => this.worker === worker && this.close();
      worker.on("message", ({ id, samples, rate, error }) => {
        const job = this.waiting.get(id);
        this.waiting.delete(id);
        if (error) job?.reject(Error(error));
        else job?.resolve({ samples, rate });
      });
      worker.on("error", failed);
      worker.on("exit", failed);
      worker.unref?.();
    }
    this.rest();
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage({ id, text, clip, rate });
    });
  }
  // Hands over 24 kHz PCM16, one sentence at a time. Newer speech or hush()
  // ends it, and then nothing more is handed over.
  async say(text, play, clip = this.clip) {
    const turn = ++this.speech;
    let seconds = 0;
    for (const sentence of sentences(text)) {
      const { samples } = await this.generate(sentence, clip);
      if (turn !== this.speech) return null;
      play(Buffer.from(toPcm16(samples).buffer));
      seconds += samples.length / rate;
    }
    return seconds;
  }
  hush() {
    this.speech++;
  }

  /* Learning a voice */
  // Returns what is wrong with the clip, or nothing once it can be heard.
  async learn(pcm, play) {
    this.draft = null;
    const turn = ++this.speech;
    if (!this.installed) return "Download the voice model first.";
    const audio = pcm.subarray(0, longest * rate);
    if (audio.length < shortest * rate)
      return `That clip is only ${Math.floor(audio.length / rate)} seconds long. Use at least ${shortest} seconds.`;
    let peak = 0;
    for (const x of audio) peak = Math.max(peak, Math.abs(x));
    if (peak < 1000)
      return "That clip is too quiet. Speak closer to the microphone.";
    const { samples, seconds } = speechOnly(audio, rate);
    if (seconds < shortest * 0.6)
      return "There isn’t enough speech in that clip. Leave out music and long pauses.";
    // Everyone is brought to the same loudness.
    const level = Math.sqrt(
      samples.reduce((sum, x) => sum + x * x, 0) / samples.length,
    );
    const gain = Math.min(0.1 / level, 0.95 / (peak / 32768));
    const speech = samples.map((x) => x * gain);
    const print = async (part, at = rate) => unit(await this.embed(part, at));
    const whole = await print(speech);
    const step = 5 * rate;
    for (let at = 0; at + step <= speech.length; at += step)
      if (dot(await print(speech.slice(at, at + step)), whole) < alone)
        return "Potato hears more than one voice in that clip. Use one person, without music.";
    // Some parts of a clip copy better than others. Keep the closest one.
    const size = 10 * rate;
    const last = speech.length - size;
    const choices = [
      speech.slice(0, 24 * rate),
      ...(last > 0
        ? [0, last >> 1, last].map((at) => speech.slice(at, at + size))
        : []),
    ];
    let best;
    for (const clip of choices) {
      const copy = await this.generate(probe, clip);
      if (turn !== this.speech) return "Stopped. Try again.";
      const score = dot(await print(copy.samples, copy.rate), whole);
      if (!best || score > best.score) best = { clip, score };
    }
    this.draft = best.clip;
    await this.sample(play);
  }
  sample(play) {
    const clip = this.draft || this.clip;
    return clip && this.say(greeting, play, clip);
  }
  // Only kept once the person says the voice may be used.
  keep(allowed) {
    if (allowed !== true) throw Error("Confirm that you may use this voice.");
    if (!this.draft) throw Error("Record or choose a clip first.");
    if (!this.vault.isEncryptionAvailable())
      throw Error("Windows can’t encrypt the clip, so it wasn’t saved.");
    const pcm = toPcm16(this.draft);
    const temporary = this.file + ".new";
    fs.writeFileSync(
      temporary,
      this.vault.encryptString(Buffer.from(pcm.buffer).toString("base64")),
    );
    move(temporary, this.file);
    this.clip = this.draft;
    this.draft = null;
  }
  cancel() {
    this.hush();
    this.stopping?.abort();
    this.draft = null;
  }
  forget() {
    this.cancel();
    fs.rmSync(this.file, { force: true });
    this.clip = null;
    this.close();
  }
}
// How alike five seconds and the whole clip are when one person speaks.
const alone = 0.5;
module.exports = { CustomVoice, sentences, rate, shortest };
