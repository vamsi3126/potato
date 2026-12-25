// The bar at rest. It only grows when there is something to show.
const compact = { width: 240, height: 42 };
// How big the island is while it rests. The person chooses within these, up to
// the whole screen it is on.
const island = {
  width: { least: 270, normal: 300, most: 10000 },
  height: { least: 90, normal: 101, most: 10000 },
};
const islandLimits = (area) => ({
  width: { ...island.width, most: Math.max(island.width.least, area.width) },
  height: {
    ...island.height,
    most: Math.max(island.height.least, area.height),
  },
});
const fits = (value) =>
  !!value &&
  typeof value === "object" &&
  Object.keys(value).length === 2 &&
  Object.entries(island).every(
    ([side, { least, most }]) =>
      Number.isInteger(value[side]) &&
      value[side] >= least &&
      value[side] <= most,
  );
const islandSize = (value) =>
  fits(value)
    ? value
    : { width: island.width.normal, height: island.height.normal };

// Keep the bar's top center as its anchor. A panel that grows near a
// display edge may have to shift, but closing it should undo that shift.
// Dragging either size establishes a new anchor on the current display.
class BarBounds {
  // At fractional scale Electron can report a larger size than we set.
  fit(screen, current, size = this.last ?? current) {
    const { bounds, workArea } = screen.getDisplayMatching(current);
    // Electron can return a display even when the bar's screen is gone.
    if (
      current.x + current.width <= bounds.x ||
      current.y + current.height <= bounds.y ||
      current.x >= bounds.x + bounds.width ||
      current.y >= bounds.y + bounds.height
    )
      return this.place(screen.getPrimaryDisplay().workArea, null, size);
    return this.place(workArea, current, size);
  }

  // Its size, as it was asked for.
  size() {
    const { width, height } = this.last ?? compact;
    return { width, height };
  }

  // Where it belongs right now.
  goal() {
    return this.last;
  }

  // Where the bar hangs, for a sheet that should line up with it.
  anchor() {
    if (!this.last) return this.last;
    const { x, y, width } = this.last;
    return { center: this.sent ? x + width / 2 : this.center, top: y };
  }

  // Send the bar to a side, a corner or the middle of a display. The anchor
  // lies on the edge itself, so any size of the bar ends flush with it.
  send(area, { x, y }, size, pointer) {
    const now = this.last;
    const middle = {
      x: area.x + area.width / 2,
      y: area.y + area.height / 2,
    };
    const at = { x: now.x + now.width / 2, y: now.y + now.height / 2 };
    if (x === "near") x = at.x < middle.x ? "left" : "right";
    if (y === "near") y = at.y < middle.y ? "top" : "bottom";
    if (x === "aside") {
      const off = at.x - middle.x;
      // From the middle, away from the pointer. From a side, to the other.
      x = (
        Math.abs(off) < area.width / 8
          ? (pointer?.x ?? middle.x) >= middle.x
          : off > 0
      )
        ? "left"
        : "right";
    }
    if (x === "left") this.center = area.x;
    else if (x === "right") this.center = area.x + area.width;
    else if (x === "middle") this.center = middle.x;
    if (y === "top") this.top = area.y;
    else if (y === "bottom") this.top = area.y + area.height;
    else if (y === "middle") this.top = Math.round(middle.y - size.height / 2);
    this.sent = true;
    return this.place(area, now, this.size());
  }

  place(area, current, size = compact) {
    const within = (value, low, high) =>
      Math.min(high, Math.max(low, Math.ceil(value)));
    const width = within(size.width, 180, area.width);
    const height = within(size.height, compact.height, area.height);
    if (!current) {
      this.sent = false;
      this.center = area.x + area.width / 2;
      this.top = area.y;
    } else if (current.x !== this.last?.x || current.y !== this.last?.y) {
      this.sent = false;
      this.center = current.x + (this.last?.width ?? current.width) / 2;
      this.top = current.y;
    }
    const x = Math.max(
      area.x,
      Math.min(
        Math.round(this.center - width / 2),
        area.x + area.width - width,
      ),
    );
    const y = Math.max(
      area.y,
      Math.min(this.top, area.y + area.height - height),
    );
    this.last = { x, y, width, height };
    return this.last;
  }
}
module.exports = { compact, islandLimits, fits, islandSize, BarBounds };
