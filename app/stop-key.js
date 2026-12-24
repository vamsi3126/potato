// The key that stops Potato from anywhere. Potato takes it from other apps
// only while there is something to stop, so it works as usual otherwise.
const stopKey = (platform = process.platform) =>
  platform === "win32"
    ? { key: "Delete", press: "delete", name: "Delete" }
    : { key: "Escape", press: "escape", name: "Esc" };

class StopKey {
  constructor({ shortcuts, active, stop, taken, key = stopKey() }) {
    Object.assign(this, { shortcuts, active, stop, taken, ...key });
    this.lent = false;
  }
  // Hold the key while Potato is active, and give it back afterwards.
  sync() {
    if (this.lent) return;
    const held = this.shortcuts.isRegistered(this.key);
    if (!this.active()) {
      if (held) this.shortcuts.unregister(this.key);
      return;
    }
    if (held) return;
    if (this.shortcuts.register(this.key, () => this.stop())) this.told = false;
    else if (!this.told) {
      this.told = true;
      this.taken?.(this.name);
    }
  }
  // Potato can press this key in an app without stopping itself.
  async lend(text, press) {
    if (text.trim().toLowerCase() !== this.press) return press();
    this.lent = true;
    if (this.shortcuts.isRegistered(this.key))
      this.shortcuts.unregister(this.key);
    try {
      return await press();
    } finally {
      this.lent = false;
      this.sync();
    }
  }
}
module.exports = { StopKey, stopKey };
