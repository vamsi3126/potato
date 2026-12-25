// Choose a part of the screen by dragging over a still picture of it.
class Snip {
  constructor({ ipc, open, grab }) {
    Object.assign(this, { open, grab });
    const from = (event) =>
      this.win &&
      !this.win.isDestroyed() &&
      event.sender === this.win.webContents;
    ipc.handle("snip:picture", (event) => (from(event) ? this.shown : null));
    ipc.on("snip:ready", (event) => {
      if (!from(event)) return;
      this.win.show();
      this.win.focus();
    });
    ipc.on("snip:done", (event, box) => {
      if (from(event)) this.finish(box);
    });
  }
  get active() {
    return !!this.win;
  }
  finish(box) {
    const { win, settle } = this;
    this.win = this.settle = this.shown = undefined;
    if (win && !win.isDestroyed()) win.destroy();
    settle?.(box || null);
  }
  // Resolves with the chosen part as an image, or null when it was cancelled.
  async choose(display, hint) {
    if (this.active || this.starting) return null;
    this.starting = true;
    let picture;
    try {
      picture = await this.grab(display);
      if (!picture || picture.isEmpty()) throw Error("Screenshot failed.");
      this.shown = {
        src: "data:image/jpeg;base64," + picture.toJPEG(92).toString("base64"),
        hint,
      };
      this.win = this.open(display);
    } finally {
      this.starting = false;
    }
    const { win } = this;
    const box = await new Promise((resolve) => {
      this.settle = resolve;
      win.on("closed", () => {
        if (this.win === win) this.finish(null);
      });
    });
    const part = box && region(box, picture.getSize());
    return part ? picture.crop(part) : null;
  }
}
// Shares of the screen, from 0 to 1, as whole pixels inside the picture.
function region(box, { width, height }) {
  const { x, y, w, h } = box;
  if (![x, y, w, h].every((n) => Number.isFinite(n) && n >= 0 && n <= 1))
    return null;
  const left = Math.min(width - 1, Math.round(x * width));
  const top = Math.min(height - 1, Math.round(y * height));
  return {
    x: left,
    y: top,
    width: Math.max(1, Math.min(width - left, Math.round(w * width))),
    height: Math.max(1, Math.min(height - top, Math.round(h * height))),
  };
}
module.exports = { Snip, region };
