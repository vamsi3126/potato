// The background of every Potato window is light, dark or the system's choice.
// The color of its buttons is separate, and the person can pick any.
const { app, BrowserWindow, nativeTheme } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const modes = ["light", "dark", "system"];
const start = "#35c98a";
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
      at === (step > 0 ? 1 : 0) ||
      backgrounds.every((b) => contrast(hex, b) >= least)
    )
      return hex;
  }
}
// One picked color, made to work on a black or a white window: the color of a
// button, what is written on it, and the same color as text and icons.
function shades(color, dark) {
  const hsl = toHsl(color);
  const step = dark ? 0.01 : -0.01;
  const fill = readable(hsl, step, [dark ? "#000000" : "#ffffff"], 2);
  const [h, s] = hsl;
  const on = ["#ffffff", toHex(h, Math.min(s, 0.8), 0.04)].sort(
    (a, b) => contrast(b, fill) - contrast(a, fill),
  )[0];
  const text = readable(hsl, step, [dark ? "#333333" : "#dedede"], 4.6);
  return { fill, on, text };
}
// Each window reads its own names, so one color reaches all of them.
function css(color, dark) {
  const { fill, on, text } = shades(color, dark);
  const values = {
    accent: fill,
    on,
    brass: text,
    "color-primary": fill,
    "color-accent": fill,
    "color-sky": fill,
    "color-indigo": fill,
    "color-on-light": on,
    "color-ice": text,
  };
  const lines = Object.entries(values).map(
    ([name, value]) => `--${name}:${value}!important;`,
  );
  return `:root:not(.island){${lines.join("")}}`;
}
// Before 1.2 a custom color also chose the background. Keep both as they were.
function restore(mode, picked, old) {
  if (isColor(picked))
    return { mode: modes.includes(mode) ? mode : "system", color: picked };
  if (mode === "custom" && isColor(old))
    return { mode: light(old) < 0.045 ? "dark" : "light", color: old };
  return { mode: modes.includes(mode) ? mode : "system", color: start };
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
const isDark = () => nativeTheme.shouldUseDarkColors;
// The color of the buttons, which the pointer dot shares.
const accent = () => shades(color, isDark()).fill;
// The notch island stays black. Marks drawn over other apps keep the one color
// that is clear on any page, but Potato's pointer follows the theme.
function sheet(url) {
  if (/\/island\.html$/.test(url)) return "";
  if (/\/overlay\.html$/.test(url)) return `:root{--color-dot:${accent()}}`;
  return css(color, isDark());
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
  nativeTheme.themeSource = mode;
  for (const win of BrowserWindow.getAllWindows()) paint(win.webContents);
  tinted(accent());
}
let changed = () => {};
let tinted = () => {};
// onAccent hears the theme's color at the start and each time it changes.
function init(onChange, onAccent = tinted) {
  changed = onChange;
  tinted = onAccent;
  const last = restore(
    read("potato-theme.txt"),
    read("potato-button.txt"),
    read("potato-color.txt"),
  );
  mode = last.mode;
  color = last.color.toLowerCase();
  app.on("browser-window-created", (_, win) =>
    win.webContents.on("dom-ready", () => {
      styled.delete(win.webContents);
      paint(win.webContents);
    }),
  );
  // On the system theme, day and night can change while Potato runs.
  nativeTheme.on("updated", () => {
    for (const win of BrowserWindow.getAllWindows()) paint(win.webContents);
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
  fs.writeFileSync(file("potato-button.txt"), color);
}
function setMode(value) {
  if (!modes.includes(value)) throw Error("Choose a theme.");
  mode = value;
  apply();
  changed();
  save();
}
// A drag sends many colors. Only the last is saved.
function setColor(value) {
  if (!isColor(value)) throw Error("Choose a color.");
  color = value.toLowerCase();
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
const background = () => (isDark() ? "#000000" : "#ffffff");

module.exports = {
  accent,
  background,
  contrast,
  css,
  init,
  restore,
  setColor,
  setMode,
  shades,
  start,
  state: () => ({ theme: mode, themeColor: color, themeStart: start }),
};
