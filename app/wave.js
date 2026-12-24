// Hills for the background of the setup window, see sky.js.
const hash = (n) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};
const noise = (x) => {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash(i) * (1 - u) + hash(i + 1) * u;
};
function ridge(x, seed) {
  let value = 0;
  let size = 0.56;
  let rate = 1;
  for (let octave = 0; octave < 6; octave++) {
    value +=
      size * (1 - Math.abs(2 * noise(x * rate + seed + octave * 17) - 1));
    size *= 0.46;
    rate *= 2.07;
  }
  return value;
}
// The voice shape: soft rounded bars that breathe while it is quiet and rise
// from the middle with the real microphone level.
const barWidth = 3,
  barGap = 3;
// How tall one bar is, from 0 to 1. `place` runs from -1 to 1 across the row.
function barHeight(place, index, level, time) {
  const middle = Math.cos((place * Math.PI) / 2) ** 1.4;
  const breath = 0.5 + 0.5 * Math.sin(time / 520 - Math.abs(place) * 2.4);
  // Two slow beats that never line up keep neighbours from moving as one.
  const dance =
    0.62 +
    0.24 * Math.sin(time / 130 + index * 1.9) +
    0.14 * Math.sin(time / 83 + index * 3.7);
  return Math.min(1, middle * (0.1 + 0.1 * breath + 0.9 * level * dance));
}
// The island's voice shape: columns of little blocks, stacked from the bottom,
// that run from green to pink.
const blockRows = 7;
const blockColors = [
  [53, 224, 161],
  [255, 210, 63],
  [255, 122, 61],
  [255, 61, 129],
];
function blockCount(place, index, level, time) {
  return 1 + Math.round(barHeight(place, index, level, time) * (blockRows - 1));
}
function blockColor(at) {
  const x = at * (blockColors.length - 1);
  const i = Math.min(blockColors.length - 2, Math.floor(x));
  const mixed = blockColors[i].map((from, n) =>
    Math.round(from + (blockColors[i + 1][n] - from) * (x - i)),
  );
  return `rgb(${mixed.join()})`;
}
function drawBlocks(context, width, height, level, time) {
  const gap = 2;
  const count = Math.max(2, Math.round((width + gap) / 5.5));
  const wide = (width + gap) / count - gap,
    tall = (height + gap) / blockRows - gap;
  for (let i = 0; i < count; i++) {
    const at = i / (count - 1);
    context.fillStyle = blockColor(at);
    const lit = blockCount(2 * at - 1, i, level, time);
    for (let row = 0; row < lit; row++) {
      context.beginPath();
      context.roundRect(
        i * (wide + gap),
        height - tall - row * (tall + gap),
        wide,
        tall,
        1,
      );
      context.fill();
    }
  }
}
function drawWave(canvas, level, time) {
  const ratio = Math.min(2, devicePixelRatio) || 1;
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!width) return;
  if (canvas.width !== Math.round(width * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const context = canvas.getContext("2d");
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  if (canvas.dataset.look === "blocks")
    return drawBlocks(context, width, height, level, time);
  context.fillStyle = getComputedStyle(canvas).getPropertyValue("--color-ice");
  const step = barWidth + barGap;
  const count = Math.max(1, Math.floor((width + barGap) / step));
  const left = (width - count * step + barGap) / 2;
  for (let i = 0; i < count; i++) {
    const place = count > 1 ? (2 * i) / (count - 1) - 1 : 0;
    const tall =
      barWidth + barHeight(place, i, level, time) * (height - barWidth - 2);
    context.globalAlpha = 1 - 0.55 * Math.abs(place);
    context.beginPath();
    context.roundRect(
      left + i * step,
      (height - tall) / 2,
      barWidth,
      tall,
      barWidth / 2,
    );
    context.fill();
  }
  context.globalAlpha = 1;
}
// Draws only while the canvas is on screen. Levels arrive with the audio.
class Wave {
  constructor(canvas) {
    this.canvas = canvas;
    this.level = this.target = 0;
    this.still = matchMedia("(prefers-reduced-motion: reduce)");
  }
  set(level) {
    this.target = Math.max(0, Math.min(1, level));
  }
  start() {
    if (this.frame) return;
    const step = (time) => {
      this.level += (this.target - this.level) * 0.22;
      drawWave(this.canvas, this.level, this.still.matches ? 0 : time);
      this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }
  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = null;
    this.level = this.target = 0;
  }
}
// Speech sits between about -50 and -15 dB. Map that range to the bars.
function loudness(bytes) {
  const samples = ArrayBuffer.isView(bytes)
    ? new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
    : new Int16Array(bytes);
  let power = 0;
  for (const sample of samples) power += sample * sample;
  const db = 10 * Math.log10(power / samples.length / 2 ** 30 + 1e-9);
  return Math.max(0, Math.min(1, (db + 52) / 36));
}
if (typeof module !== "undefined")
  module.exports = { loudness, barHeight, blockColor, blockCount, ridge };
