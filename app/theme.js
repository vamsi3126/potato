// Themes for every Potato window: light, dark, the system's choice, or one
// built from a color the person picks.
const { app, BrowserWindow, nativeTheme } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const modes = ["light", "dark", "system", "custom"];
const start = "#1f4d3a";
const isColor = (value) =>
  typeof value === "string" && /^#[\da-f]{6}$/i.test(value);

const channels = (hex) =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
function toHsl(hex) {
  const [r, g, b] = channels(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h =
    max === r
      ? ((g - b) / d + 6) % 6
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return [h * 60, s, l];
}
function toHex(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const part = (n) => {
    const k = (n + h / 30) % 12;
    const value = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return "#" + part(0) + part(8) + part(4);
}
function light(hex) {
  const [r, g, b] = channels(hex).map((n) =>
    n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}
// Keep the hue, and move toward black or white only until it can be read.
function readable([h, s, l], step, backgrounds, least) {
  for (let next = l; ; next += step) {
    const at = Math.min(1, Math.max(0, next));
    const hex = toHex(h, s, at);
    if (
      at === 0 ||
      at === 1 ||
      backgrounds.every((b) => contrast(hex, b) >= least)
    )
      return hex;
  }
}
// A dark shade makes a dark window and any other shade a light one.
function palette(color) {
  const [h, s, l] = toHsl(color);
  const dark = light(color) < 0.045;
  const tint = (most, at) => toHex(h, Math.min(s, most), at);
  const bg = dark ? tint(0.4, 0.085) : tint(0.5, 0.968);
  const rail = dark ? tint(0.36, 0.13) : tint(0.45, 0.922);
  const step = dark ? 0.01 : -0.01;
  const text = (most, at, least) =>
    readable([h, Math.min(s, most), at], step, [bg, rail], least);
  const accent = readable(
    [h, s, dark ? Math.max(l, 0.6) : l],
    step,
    [bg, rail],
    4.6,
  );
  const on = ["#ffffff", tint(0.5, 0.08)].sort(
    (a, b) => contrast(b, accent) - contrast(a, accent),
  )[0];
  return {
    dark,
    bg,
    rail,
    ink: text(0.35, dark ? 0.93 : 0.13, 10),
    muted: text(0.16, dark ? 0.68 : 0.38, 4.8),
    line: dark ? tint(0.28, 0.23) : tint(0.35, 0.82),
    hover: dark ? tint(0.32, 0.18) : tint(0.42, 0.87),
    accent,
    on,
  };
}
// Each window reads its own names, so one color reaches all of them.
function css(color) {
  const p = palette(color);
  const [surface, well] = p.dark ? [p.rail, p.bg] : [p.bg, p.rail];
  const values = {
    bg: p.bg,
    rail: p.rail,
    ink: p.ink,
    muted: p.muted,
    line: p.line,
    hover: p.hover,
    accent: p.accent,
    on: p.on,
    brass: p.accent,
    surface,
    key: p.hover,
    "color-surface-solid": surface,
    "color-surface-top": surface,
    "color-surface-bottom": surface,
    "color-well": well,
    "color-text": p.ink,
    "color-text-2": p.muted,
    "color-text-3": p.muted,
    "color-line": p.line,
    "color-fill": p.hover,
    "color-fill-hover": p.line,
    "color-primary": p.accent,
    "color-accent": p.accent,
    "color-sky": p.accent,
    "color-on-light": p.on,
    "color-ice": p.accent,
    "color-outline": p.muted,
  };
  const lines = Object.entries(values).map(
    ([name, value]) => `--${name}:${value}!important;`,
  );
  return `:root:not(.island){${lines.join("")}}`;
}

let mode = "system";
let color = start;
let saved = "";
const styled = new WeakMap();
const file = (name) => path.join(app.getPath("userData"), name);
const read = (name) => {
  try {
    return fs.readFileSync(file(name), "utf8").trim();
  } catch {
    return "";
  }
};
// The theme's own color: what buttons, the pointer dot and the glow use.
const accent = () =>
  mode === "custom"
    ? palette(color).accent
    : nativeTheme.shouldUseDarkColors
      ? "#d5b36a"
      : start;
// The notch island stays black. Marks drawn over other apps keep the one color
// that is clear on any page, but Potato's pointer follows the theme.
function sheet(url) {
  if (/\/island\.html$/.test(url)) return "";
  if (/\/overlay\.html$/.test(url)) return `:root{--color-dot:${accent()}}`;
  return mode === "custom" ? css(color) : "";
}
async function paint(contents) {
  if (contents.isDestroyed()) return;
  // One change at a time per window, or a fast drag leaves old styles behind.
  const entry = styled.get(contents) || {};
  styled.set(contents, entry);
  if (entry.busy) {
    entry.again = true;
    return;
  }
  entry.busy = true;
  try {
    do {
      entry.again = false;
      const before = entry.key;
      const style = sheet(contents.getURL());
      entry.key = style ? await contents.insertCSS(style) : undefined;
      if (before) await contents.removeInsertedCSS(before);
    } while (entry.again);
  } catch {
    // The window closed while its colors changed.
  } finally {
    entry.busy = false;
  }
}
function apply() {
  nativeTheme.themeSource =
    mode === "custom" ? (palette(color).dark ? "dark" : "light") : mode;
  for (const win of BrowserWindow.getAllWindows()) paint(win.webContents);
  tinted(accent());
}
let changed = () => {};
let tinted = () => {};
// onAccent hears the theme's color at the start and each time it changes.
function init(onChange, onAccent = tinted) {
  changed = onChange;
  tinted = onAccent;
  const before = read("potato-theme.txt");
  if (modes.includes(before)) mode = before;
  const last = read("potato-color.txt");
  if (isColor(last)) color = last.toLowerCase();
  app.on("browser-window-created", (_, win) =>
    win.webContents.on("dom-ready", () => {
      styled.delete(win.webContents);
      paint(win.webContents);
    }),
  );
  // On the system theme, day and night can change while Potato runs.
  nativeTheme.on("updated", () => {
    for (const win of BrowserWindow.getAllWindows())
      if (/\/overlay\.html$/.test(win.webContents.getURL()))
        paint(win.webContents);
    tinted(accent());
  });
  apply();
}
let timer;
function save() {
  const next = mode + color;
  if (next === saved) return;
  saved = next;
  fs.writeFileSync(file("potato-theme.txt"), mode);
  fs.writeFileSync(file("potato-color.txt"), color);
}
function setMode(value) {
  if (!modes.includes(value)) throw Error("Choose a theme.");
  mode = value;
  apply();
  changed();
  save();
}
// Picking a color switches to it. A drag sends many; only the last is saved.
function setColor(value) {
  if (!isColor(value)) throw Error("Choose a color.");
  color = value.toLowerCase();
  mode = "custom";
  apply();
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      save();
    } catch {
      // The color still applies until Potato quits.
    }
  }, 250);
}
const background = () =>
  mode === "custom"
    ? palette(color).bg
    : nativeTheme.shouldUseDarkColors
      ? "#121a16"
      : "#faf7ef";

module.exports = {
  accent,
  background,
  contrast,
  css,
  init,
  palette,
  setColor,
  setMode,
  state: () => ({ theme: mode, themeColor: color }),
};
