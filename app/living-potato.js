// Potato's own face, alive. The mouth moves only with Potato's own speech, the
// eyes blink now and then, and they look at the screen while Potato reads it.
// The shape is the one in potato.svg.
const mouthPath = (open, round) => {
  const half = 7 * (1 - 0.42 * round * Math.min(1, open * 3)),
    [left, right] = [24.5 - half, 24.5 + half];
  const lip = 30.5 + (37 - 30.5) * (1 - open) - 2 * open;
  return `M${left} 30.500Q24.500 ${lip} ${right} 30.500Q24.500 ${37 + 11 * open} ${left} 30.500Z`;
};
// The mouth for each of the 22 sounds Windows reports as it speaks: how open,
// then how round. The first is silence and the last is p, b and m.
const visemes = [
  [0, 0],
  [0.7, 0],
  [1, 0],
  [0.8, 0.7],
  [0.6, 0],
  [0.5, 0.5],
  [0.35, 0],
  [0.35, 1],
  [0.6, 0.9],
  [0.9, 0.6],
  [0.7, 0.8],
  [0.9, 0.1],
  [0.45, 0.1],
  [0.35, 0.6],
  [0.4, 0],
  [0.2, 0],
  [0.3, 0.7],
  [0.25, 0],
  [0.12, 0.2],
  [0.25, 0],
  [0.35, 0],
  [0, 0.2],
];
// Where the middle of the screen is, seen from the face: down from the top
// edge, left from the right edge and up from the bottom.
function towards(face, area) {
  const side = (at, start, size) =>
    Math.max(-1, Math.min(1, ((start + size / 2 - at) / (size / 2)) * 1.4));
  return {
    x: side(face.x, area.x, area.width),
    y: side(face.y, area.y, area.height),
  };
}
// How a moment of sound shapes the mouth. Loud is open. Deep sounds, like oo
// and oh, are round.
function shape(samples, bins) {
  let power = 0;
  for (const s of samples) power += s * s;
  const db = 10 * Math.log10(power / samples.length + 1e-9);
  const open = Math.max(0, Math.min(1, (db + 46) / 32));
  const sum = (from, to) => bins.slice(from, to).reduce((a, b) => a + b, 0);
  // Bins are about 94 Hz wide at 48 kHz.
  const low = sum(2, 8) / 6,
    high = sum(9, 32) / 23;
  const round = Math.max(0, Math.min(1, (low - high) / (low + 1) - 0.25) * 1.6);
  return [open, Math.min(1, round)];
}
class LivingPotato {
  constructor(place) {
    const face = document.createElement("div");
    face.className = "potato";
    face.innerHTML =
      '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 3C33 3 41 10 43 20C45 31 40 45 26 45C12 45 4 37 5 25C6 13 13 3 24 3Z" fill="#d9a35f"/><path d="M14 14q2-3 5-4M35 34q2-2 3-5" fill="none" stroke="#a87035" stroke-width="2" stroke-linecap="round"/><g class="look"><g class="blink" fill="#3a2412"><circle cx="18" cy="22" r="3.300"/><circle cx="31" cy="22" r="3.300"/><circle cx="19.100" cy="20.800" r="1.100" fill="#fff"/><circle cx="32.100" cy="20.800" r="1.100" fill="#fff"/></g></g><path class="mouth" fill="#3a2412" stroke="#3a2412" stroke-width="2.400" stroke-linejoin="round"/></svg>';
    place.append(face);
    this.face = face;
    this.eyes = face.querySelector(".look");
    this.lids = face.querySelector(".blink");
    this.mouth = face.querySelector(".mouth");
    this.still = matchMedia("(prefers-reduced-motion: reduce)");
    this.now = [0, 0];
    this.next = [0, 0];
    this.draw();
    this.blink();
  }
  draw() {
    this.mouth.setAttribute("d", mouthPath(...this.now));
  }
  // Move towards a mouth shape. A frame is drawn only while it changes.
  speak(open, round = 0) {
    this.next = [open, round];
    this.frame ??= requestAnimationFrame(() => this.move());
  }
  move() {
    this.frame = null;
    this.now = this.now.map((v, i) => v + (this.next[i] - v) * 0.5);
    const done = this.now.every((v, i) => Math.abs(this.next[i] - v) < 0.01);
    if (done) this.now = this.next;
    this.draw();
    if (!done) this.frame = requestAnimationFrame(() => this.move());
  }
  viseme(id) {
    this.speak(...(visemes[id] || visemes[0]));
  }
  // Blinks come at uneven times, as real ones do.
  blink() {
    setTimeout(
      () => {
        if (!this.still.matches && !document.hidden)
          this.lids.animate?.(
            [{}, { transform: "scaleY(0.08)", offset: 0.5 }, {}],
            170,
          );
        this.blink();
      },
      2200 + Math.random() * 4800,
    );
  }
  // Look at the screen, reading across it, or back at the person.
  watch(on) {
    if (on === !!this.watching) return;
    this.watching = on;
    clearTimeout(this.reading);
    if (on) this.read();
    else this.eyes.style.transform = "";
  }
  read() {
    const at = this.face.getBoundingClientRect();
    const to = towards(
      {
        x: window.screenX + at.x + at.width / 2,
        y: window.screenY + at.y + at.height / 2,
      },
      {
        x: screen.availLeft || 0,
        y: screen.availTop || 0,
        width: screen.availWidth,
        height: screen.availHeight,
      },
    );
    const drift = () => (this.still.matches ? 0 : Math.random() * 2 - 1);
    // Small moves from side to side, along the lines being read.
    const x = to.x * 4 + drift() * (1.6 - Math.abs(to.x)),
      y = to.y * 3.6 + drift() * 0.4;
    this.eyes.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
    this.reading = setTimeout(() => this.read(), 380 + Math.random() * 700);
  }
}
if (typeof module !== "undefined")
  module.exports = { mouthPath, shape, towards, visemes };
