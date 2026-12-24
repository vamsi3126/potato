// While Potato works, its island must not be in the pictures it takes of the
// screen or under its clicks. On Windows it stays in sight for that: it is left
// out of every picture, and clicks go through it. Elsewhere it hides instead.
// Only restore a window we parked ourselves. User-initiated hides take priority.
class Visibility {
  constructor(win, { stay = false, cursor, acting } = {}) {
    Object.assign(this, { win, stay, cursor, acting });
    this.away = false;
  }
  get parked() {
    return this.away;
  }
  // Opening or closing the bar by hand ends the parking too.
  set parked(value) {
    this.away = value;
    if (!value) this.solid();
  }
  // Automatic listening can hand focus back before the first paint on Windows.
  showOnReady(activate, listening, platform = process.platform) {
    if (platform !== "win32" || !listening) return activate();
    if (!this.parked && !this.win.isDestroyed() && !this.win.isVisible())
      this.win.showInactive();
  }
  covers(point) {
    const b = this.win.getBounds();
    return (
      point.x >= b.x &&
      point.y >= b.y &&
      point.x < b.x + b.width &&
      point.y < b.y + b.height
    );
  }
  // True when something changed on the screen, which needs a moment.
  park(point) {
    if (this.win.isDestroyed() || !this.win.isVisible() || this.win.isFocused())
      return false;
    if (point && !this.covers(point)) return false;
    if (!this.stay) {
      this.away = true;
      this.win.hide();
      return true;
    }
    const changed = !this.away || !this.through;
    this.away = true;
    if (!this.unseen) this.win.setContentProtection((this.unseen = true));
    this.pass(true);
    this.watch();
    return changed;
  }
  pass(through) {
    if (this.through === through || this.win.isDestroyed()) return;
    this.through = through;
    this.win.setIgnoreMouseEvents(through);
  }
  // Stop and Mute still work: the person's own pointer on the island makes it
  // solid. A pointer that Potato itself left there doesn't.
  watch() {
    if (this.timer || !this.cursor) return;
    let own = this.cursor();
    this.timer = setInterval(() => {
      if (this.win.isDestroyed()) return this.solid();
      const at = this.cursor();
      if (this.acting?.()) own = at;
      const moved = at.x !== own.x || at.y !== own.y;
      this.pass(!(moved && this.win.isVisible() && this.covers(at)));
    }, 80);
    this.timer.unref?.();
  }
  solid() {
    clearInterval(this.timer);
    this.timer = null;
    if (this.win.isDestroyed()) return;
    if (this.through) this.pass(false);
    if (this.unseen) this.win.setContentProtection((this.unseen = false));
  }
  // Temporarily reveal a bar we hid for capture. Hide it again before
  // rechecking the target, unless the user has taken focus.
  review(visible) {
    if (!this.parked || this.win.isDestroyed() || this.stay) return;
    if (visible) this.win.showInactive();
    else if (!this.win.isFocused()) this.win.hide();
  }
  restore() {
    if (!this.parked) return;
    this.parked = false;
    // Closed by hand while Potato worked, it stays closed.
    if (!this.stay && !this.win.isDestroyed() && !this.win.isVisible())
      this.win.showInactive();
  }
}

function watchActiveWindow(win, onActive, intervalMs = 200) {
  const timer = setInterval(() => {
    if (win.isDestroyed()) {
      clearInterval(timer);
      return;
    }
    if (!win.isFocused()) onActive();
  }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

module.exports = { Visibility, watchActiveWindow };
