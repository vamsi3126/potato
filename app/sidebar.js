// The small bar in the corner while Potato's big bar is closed: the potato, a
// video button and a screenshot button. It never takes the keyboard, and it is
// left out of pictures and videos of the screen.
const base = { width: 56, height: 174 };
// From about a centimeter wide up to the full height of the screen.
const widths = { least: 38, normal: 56 };
const within = (value, low, high) => Math.min(high, Math.max(low, value));

// What is remembered: how wide it is, its side, and how far down it sits.
function placeOf(value) {
  const v = value && typeof value === "object" ? value : {};
  return {
    width: Number.isFinite(v.width)
      ? Math.round(Math.max(v.width, widths.least))
      : widths.normal,
    side: v.side === "left" ? "left" : "right",
    down: Number.isFinite(v.down) ? within(v.down, 0, 1) : 1,
  };
}
const heightFor = (width) => Math.round((width * base.height) / base.width);
// The widest it can be on this display with its shape kept.
const widest = (area) =>
  Math.max(widths.least, Math.floor((area.height * base.width) / base.height));
// A little air above and below, as long as there is room for it.
function room(area, height) {
  const free = Math.max(0, area.height - height);
  const gap = Math.min(24, free / 2);
  return { gap, free: free - 2 * gap };
}
function boundsFor(area, place) {
  const width = Math.min(place.width, widest(area));
  const height = Math.min(area.height, heightFor(width));
  const { gap, free } = room(area, height);
  return {
    x: place.side === "left" ? area.x : area.x + area.width - width,
    y: Math.round(area.y + gap + free * place.down),
    width,
    height,
  };
}
// Where it was let go: the nearer side, at the same height.
function placeAt(area, { x, y, width, height }) {
  const { gap, free } = room(area, height);
  return {
    width,
    side: x + width / 2 < area.x + area.width / 2 ? "left" : "right",
    down: free > 0 ? within((y - area.y - gap) / free, 0, 1) : 1,
  };
}

class Sidebar {
  constructor({
    ipc,
    open,
    area,
    wanted,
    load,
    save,
    press,
    menu,
    labels,
    recording = () => null,
  }) {
    Object.assign(this, { open, area, wanted, load, save, press, labels });
    this.recording = recording;
    const from = (event) =>
      this.win &&
      !this.win.isDestroyed() &&
      event.sender === this.win.webContents;
    ipc.handle("sidebar:state", (event) => (from(event) ? this.state() : null));
    ipc.on("sidebar:press", (event, name) => {
      if (from(event) && ["potato", "video", "shot"].includes(name))
        this.press(name);
    });
    ipc.on("sidebar:menu", (event) => {
      if (from(event)) menu(this.win);
    });
    // How far the hand has gone since it took hold of the bar or its corner.
    ipc.on("sidebar:pull", (event, kind, x, y) => {
      if (
        from(event) &&
        ["move", "size"].includes(kind) &&
        Number.isFinite(x) &&
        Number.isFinite(y)
      )
        this.pull(kind, x, y);
    });
    ipc.on("sidebar:drop", (event) => {
      if (from(event)) this.drop();
    });
  }
  state() {
    return {
      side: placeOf(this.load()).side,
      recording: this.recording(),
      labels: this.labels(),
    };
  }
  pull(kind, x, y) {
    const from = (this.from ??= this.bounds());
    const area = this.area();
    if (kind === "move") {
      this.now = {
        ...from,
        x: Math.round(
          within(from.x + x, area.x, area.x + area.width - from.width),
        ),
        y: Math.round(
          within(from.y + y, area.y, area.y + area.height - from.height),
        ),
      };
    } else {
      // The outer bottom corner stays where it is. Pulling up or away from the
      // edge makes the bar bigger, whichever goes further.
      const left = placeOf(this.load()).side === "left";
      const across = left ? x : -x;
      const up = (-y * base.width) / base.height;
      const more = Math.abs(across) > Math.abs(up) ? across : up;
      const width = Math.round(
        within(from.width + more, widths.least, widest(area)),
      );
      const height = Math.min(area.height, heightFor(width));
      this.now = {
        x: left ? area.x : area.x + area.width - width,
        // At the top of the screen it goes on growing downwards.
        y: Math.max(area.y, from.y + from.height - height),
        width,
        height,
      };
    }
    this.win.setBounds(this.now);
  }
  drop() {
    if (this.now) this.save(placeAt(this.area(), this.now));
    this.from = this.now = undefined;
    this.place();
    this.refresh();
  }
  bounds() {
    return boundsFor(this.area(), placeOf(this.load()));
  }
  place() {
    if (this.win && !this.win.isDestroyed() && !this.now)
      this.win.setBounds(this.bounds());
  }
  refresh() {
    if (this.win && !this.win.isDestroyed())
      this.win.webContents.send("sidebar:state", this.state());
  }
  // The big bar can close and open again within a moment. Follow the result.
  soon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync(), 160);
    this.timer.unref?.();
  }
  sync() {
    clearTimeout(this.timer);
    if (!this.wanted()) {
      if (this.win && !this.win.isDestroyed()) this.win.hide();
      return;
    }
    if (!this.win || this.win.isDestroyed()) {
      this.win = this.open(this.bounds());
      this.win.once("ready-to-show", () => {
        if (this.wanted()) this.win.showInactive();
      });
      return;
    }
    this.place();
    this.refresh();
    if (!this.win.isVisible() && !this.win.webContents.isLoading())
      this.win.showInactive();
  }
  // Out of the way of a click that Potato is about to make.
  aside() {
    if (!this.win || this.win.isDestroyed() || !this.win.isVisible()) return;
    this.win.hide();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync(), 1500);
    this.timer.unref?.();
  }
}
module.exports = { Sidebar, placeOf, boundsFor, placeAt, widths, base };
