// Stands between the microphone and the AI. Speech is held here until the
// voice is known to be the owner's. Everything else becomes silence.
const { toPcm } = require("./voice-id");

// All counts are 20 ms blocks.
const lead = 14; // kept from before the first word
const onset = 4;
const shortest = 7; // less than this is a cough or a key press
const enough = 60; // speech needed for a first decision
const second = 110; // one more try for a long sentence
const settle = 18; // a pause this long ends a short command
const pause = 30; // the next words after this are checked again
const recheck = 100;
const again = 75; // speech between tries while somebody else talks

// Speech stands out from the room. A quiet room lets a quiet voice count.
const least = 130;
const most = 380;
const clear = 1200; // loud enough for everything that listens after this

function strength(data) {
  let power = 0;
  for (let i = 0; i < data.length; i += 2) power += data.readInt16LE(i) ** 2;
  return Math.sqrt(power / (data.length / 2));
}
function louder(data, gain) {
  if (gain <= 1) return data;
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 2) {
    const value = Math.round(data.readInt16LE(i) * gain);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, value)), i);
  }
  return out;
}

class OwnerGate {
  constructor({ rate, matches, send, ignored }) {
    Object.assign(this, { rate, matches, send, ignored });
    this.silence = Buffer.alloc(rate / 25);
    this.turn = 0;
    this.room = most / 3;
    this.gain = 1;
    this.rest();
  }
  rest() {
    this.turn++;
    this.state = "idle";
    this.parts = [];
    this.recent = [];
    this.run = this.quiet = this.voiced = this.tries = 0;
    this.checking = false;
  }
  close() {
    this.rest();
    this.state = "closed";
  }
  // The sound of the room falls to a new low quickly and rises slowly, so
  // the words themselves don't count as noise.
  hears(data) {
    const now = strength(data);
    this.room =
      now < this.room ? this.room + (now - this.room) / 5 : this.room * 1.003;
    this.room = Math.max(least / 3, this.room);
    return now > Math.min(most, this.room * 3);
  }
  push(bytes) {
    if (this.state === "closed") return;
    const data = Buffer.from(bytes);
    if (data.length !== this.rate / 25) return;
    const loud = this.hears(data);
    if (this.state === "idle") {
      this.parts.push(data);
      if (this.parts.length > lead) this.parts.shift();
      this.run = loud ? this.run + 1 : 0;
      // Real silence, not a faint copy of what was said.
      this.send(this.silence);
      if (this.run < onset) return;
      this.state = "held";
      this.voiced = this.run;
      this.quiet = 0;
      return;
    }
    if (loud) this.voiced++;
    this.quiet = loud ? 0 : this.quiet + 1;
    if (this.state === "held") {
      this.parts.push(data);
      if (this.checking) return;
      const over = this.quiet >= settle;
      if (over && this.voiced < shortest) return this.rest();
      if (over || this.voiced >= (this.tries ? second : enough))
        this.check(over);
    } else if (this.state === "open") {
      this.send(louder(data, this.gain));
      this.follow(data);
    } else {
      this.send(this.silence);
      if (this.quiet >= pause) return this.rest();
      // A TV may never pause. Notice when the owner talks over it.
      this.parts.push(data);
      if (this.parts.length > enough + second) this.parts.shift();
      if (!this.checking && this.voiced >= again) {
        this.voiced = 0;
        this.check(false);
      }
    }
  }
  async ask(parts, slack) {
    try {
      return await this.matches(toPcm(Buffer.concat(parts)), this.rate, slack);
    } catch {
      return false;
    }
  }
  async check(over) {
    const { turn } = this;
    this.checking = true;
    this.tries++;
    const ok = await this.ask([...this.parts], 0);
    if (turn !== this.turn) return;
    this.checking = false;
    if (ok) {
      const { parts } = this;
      this.state = "open";
      this.parts = [];
      this.recent = [];
      this.voiced = 0;
      // The loudest fifth is the voice itself, without its pauses.
      const levels = parts.map(strength).sort((a, b) => b - a);
      const voice = levels[Math.floor(levels.length / 5)] || clear;
      this.gain = Math.min(4, Math.max(1, clear / voice));
      for (const part of parts) this.send(louder(part, this.gain));
      if (this.quiet >= pause) this.rest();
      return;
    }
    if (this.state === "refused") {
      this.parts = this.parts.slice(-lead);
      return;
    }
    if (!over && this.tries < 2) return;
    this.refuse();
  }
  // Somebody else may talk right after the owner. Keep checking.
  follow(data) {
    if (this.quiet >= pause) return this.rest();
    this.recent.push(data);
    if (this.checking || this.voiced < recheck) return;
    const { turn } = this;
    const parts = this.recent;
    this.recent = [];
    this.voiced = 0;
    this.checking = true;
    this.ask(parts, 0.07).then((ok) => {
      if (turn !== this.turn) return;
      this.checking = false;
      if (!ok) this.refuse();
    });
  }
  refuse() {
    const { quiet } = this;
    this.rest();
    if (quiet < pause) {
      this.state = "refused";
      this.quiet = quiet;
    }
    this.ignored?.();
  }
}
module.exports = { OwnerGate };
