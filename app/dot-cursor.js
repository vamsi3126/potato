// In Potato's windows, and while Potato works in another app, the mouse pointer
// is a dot in the theme's color. Over a link it gains a ring, as the arrow
// would become a hand. Text, resize and busy pointers stay as they are.
// Windows keeps the person's own pointers in its settings, which this never
// changes, so they come back in every other app and when Potato quits. If it
// could not quit normally, they come back at the next sign-in.
const ARROW = 32512;
const HAND = 32649;
const RELOAD_CURSORS = 0x57;
// How wide the dot is, in points.
const sizes = { least: 5, normal: 7, most: 20 };

const channels = (hex) =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
// How much of a pixel lies inside a circle, for smooth edges.
const inside = (distance, radius) =>
  Math.min(1, Math.max(0, radius - distance + 0.5));

// Blue, green, red and alpha for every pixel, top row first. The middle of
// the dot is the exact point that a click lands on.
function draw(color, size, link = false, wide = sizes.normal) {
  const middle = (size - 1) / 2;
  const unit = size / 32;
  const edge = Math.max(1, wide * 0.11);
  const dot = wide / 2;
  const pixels = Buffer.alloc(size * size * 4);
  const tint = channels(color);
  const white = [255, 255, 255];
  const dark = [0, 0, 0];
  // From the outside in: a faint dark edge, white, then the color.
  const layers = [
    ...(link
      ? [
          [dot + 3, dark, 0.35],
          [dot + 2.4, tint, 1],
          [dot + 0.6, white, 1],
        ]
      : [
          [dot + 0.7, dark, 0.35],
          [dot, white, 1],
        ]),
    [dot - edge, tint, 1],
  ];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x - middle, y - middle);
      let rgb = [0, 0, 0];
      let alpha = 0;
      for (const [radius, paint, strength] of layers) {
        const cover = inside(distance, radius * unit) * strength;
        const next = cover + alpha * (1 - cover);
        if (next)
          rgb = rgb.map(
            (old, i) => (paint[i] * cover + old * alpha * (1 - cover)) / next,
          );
        alpha = next;
      }
      pixels.set(
        [rgb[2], rgb[1], rgb[0], alpha * 255].map(Math.round),
        (y * size + x) * 4,
      );
    }
  return pixels;
}

function windowsCursors() {
  const ffi = require("koffi");
  const user = ffi.load("user32.dll");
  const gdi = ffi.load("gdi32.dll");
  const Info = ffi.struct("PotatoIconInfo", {
    icon: "bool",
    x: "uint32",
    y: "uint32",
    mask: "void *",
    color: "void *",
  });
  const bitmap = gdi.func(
    "void * __stdcall CreateBitmap(int, int, uint32, uint32, const void *)",
  );
  const forget = gdi.func("bool __stdcall DeleteObject(void *)");
  const create = user.func("__stdcall", "CreateIconIndirect", "void *", [
    ffi.pointer(Info),
  ]);
  const replace = user.func("bool __stdcall SetSystemCursor(void *, uint32)");
  const system = user.func(
    "bool __stdcall SystemParametersInfoW(uint32, uint32, void *, uint32)",
  );
  return {
    set(id, pixels, size) {
      const color = bitmap(size, size, 1, 32, pixels);
      const mask = bitmap(
        size,
        size,
        1,
        1,
        Buffer.alloc(Math.ceil(size / 16) * 2 * size),
      );
      const middle = Math.floor(size / 2);
      const cursor =
        color &&
        mask &&
        create({ icon: false, x: middle, y: middle, mask, color });
      if (color) forget(color);
      if (mask) forget(mask);
      // Windows owns the cursor from here and frees it.
      return !!cursor && replace(cursor, id);
    },
    restore: () => system(RELOAD_CURSORS, 0, null, 0),
  };
}

class DotCursor {
  constructor(cursors) {
    this.cursors = cursors;
    this.shown = "";
  }
  show(color, scale = 1, wide = sizes.normal) {
    // An odd size has one exact middle pixel.
    const size = Math.round(16 * scale) * 2 + 1;
    const look = [color, size, wide].join();
    if (look === this.shown) return;
    this.shown = look;
    this.cursors.set(ARROW, draw(color, size, false, wide), size);
    this.cursors.set(HAND, draw(color, size, true, wide), size);
  }
  restore() {
    if (!this.shown) return;
    this.shown = "";
    this.cursors.restore();
  }
}
module.exports = { DotCursor, draw, sizes, windowsCursors };
