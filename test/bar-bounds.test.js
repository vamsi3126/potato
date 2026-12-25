const test = require("node:test");
const assert = require("node:assert/strict");
const { compact, BarBounds } = require("../app/bar-bounds");

const area = { x: -1440, y: 30, width: 1440, height: 850 };

test("the bar is compact and Settings opens around the same center", () => {
  const bar = new BarBounds();
  const initial = bar.place(area, null);
  assert.deepEqual(initial, { x: -840, y: 30, width: 240, height: 42 });
  const settings = bar.place(area, initial, { width: 352, height: 622 });
  assert.deepEqual(settings, { x: -896, y: 30, width: 352, height: 622 });
  assert.deepEqual(bar.place(area, settings, compact), initial);
});

test("a reply or Settings near a display edge never loses the dragged position", () => {
  const bar = new BarBounds();
  const dragged = { x: -240, y: 830, ...compact };
  const reply = bar.place(area, dragged, { width: 352, height: 211 });
  assert.deepEqual(reply, { x: -352, y: 669, width: 352, height: 211 });
  const settings = bar.place(area, reply, { width: 352, height: 622 });
  assert.equal(settings.y, 258);
  assert.deepEqual(bar.place(area, settings, compact), dragged);
});

test("dragging Settings to another screen updates the anchor", () => {
  const bar = new BarBounds();
  const settings = bar.place(area, null, { width: 352, height: 590 });
  const other = { x: 0, y: -900, width: 1600, height: 900 };
  const moved = { ...settings, x: 300, y: -777 };
  assert.deepEqual(bar.place(other, moved, compact), {
    x: 356,
    y: -777,
    ...compact,
  });
});

test("the bar never leaves a small display or takes a broken size", () => {
  const small = { x: 0, y: 22, width: 320, height: 514 };
  const bar = new BarBounds();
  const large = bar.place(small, null, { width: 352, height: 5000 });
  assert.deepEqual(large, { x: 0, y: 22, width: 320, height: 514 });
  const tiny = bar.place(small, null, { width: 1, height: -5 });
  assert.equal(tiny.width, 180);
  assert.equal(tiny.height, 42);
});

test("moving the island keeps the size it was asked for", () => {
  const bar = new BarBounds();
  assert.deepEqual(bar.size(), compact);
  bar.place(area, null, { width: 300, height: 101 });
  assert.deepEqual(bar.size(), { width: 300, height: 101 });
});

const primary = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1040 },
};
const secondary = {
  bounds: { x: -1440, y: 0, width: 1440, height: 880 },
  workArea: area,
};

test("display changes don't grow the bar when Windows rounds its bounds", () => {
  const bar = new BarBounds();
  const screen = { getDisplayMatching: () => primary };
  const initial = bar.place(primary.workArea, null);
  // At 175% scaling Electron reports 241 by 44 for a 240 by 42 bar.
  const rounded = { ...initial, width: 241, height: 44 };
  assert.deepEqual(bar.fit(screen, rounded), initial);
  const dragged = { ...rounded, x: 320, y: 120 };
  assert.deepEqual(bar.fit(screen, dragged), { x: 320, y: 120, ...compact });
});

test("a change on the primary display leaves the bar on the other screen", () => {
  const bar = new BarBounds();
  bar.place(primary.workArea, null);
  const dragged = { x: -880, y: 350, ...compact };
  const screen = {
    getPrimaryDisplay: () => primary,
    getDisplayMatching: (bounds) => {
      assert.deepEqual(bounds, dragged);
      return secondary;
    },
  };
  assert.deepEqual(bar.fit(screen, dragged), dragged);
});

test("a smaller work area shifts Settings without forgetting the compact position", () => {
  const bar = new BarBounds();
  const dragged = { x: -360, y: 700, ...compact };
  const settings = bar.place(area, dragged, { width: 352, height: 622 });
  const screen = {
    getDisplayMatching: () => ({
      ...secondary,
      workArea: { ...area, height: 800 },
    }),
  };
  const moved = bar.fit(screen, settings);
  assert.deepEqual(moved, { ...settings, y: 208 });
  assert.deepEqual(bar.fit(screen, moved, compact), dragged);
});

test("a disconnected display resets the bar to the primary only when fully offscreen", () => {
  const bar = new BarBounds();
  const screen = {
    getPrimaryDisplay: () => primary,
    getDisplayMatching: () => primary,
  };
  assert.deepEqual(bar.fit(screen, { x: -100, y: 400, ...compact }), {
    x: 0,
    y: 400,
    ...compact,
  });
  assert.deepEqual(bar.fit(screen, { x: -360, y: 400, ...compact }), {
    x: 840,
    y: 0,
    ...compact,
  });
});

test("the island's size stays within what fits", () => {
  const { fits, islandSize } = require("../app/bar-bounds");
  const { setOption } = require("../app/options");
  const big = { width: 1536, height: 816 };
  assert.deepEqual(setOption({}, "island", big), { island: big });
  assert.deepEqual(islandSize(big), big);
  for (const wrong of [
    undefined,
    null,
    {},
    { width: 269, height: 101 },
    { width: 300, height: 89 },
    { width: 300.5, height: 101 },
    { width: 300, height: 101, x: 1 },
  ]) {
    assert.equal(fits(wrong), false);
    assert.deepEqual(islandSize(wrong), { width: 300, height: 101 });
    assert.throws(() => setOption({}, "island", wrong));
  }
});

test("Potato moves to a side and stays flush with it at any size", () => {
  const desk = { x: 0, y: 0, width: 1920, height: 1040 };
  const rest = { width: 300, height: 101 };
  const where = (to, size = rest, pointer) => {
    const bar = new BarBounds();
    bar.place(desk, null, rest);
    bar.send(desk, to, rest, pointer);
    const { x, y } = bar.place(desk, bar.goal(), size);
    return [x, y];
  };
  assert.deepEqual(where({ x: "left" }), [0, 0]);
  assert.deepEqual(where({ x: "right" }), [1620, 0]);
  assert.deepEqual(where({ x: "right", y: "middle" }), [1620, 470]);
  assert.deepEqual(where({ x: "right", y: "bottom" }), [1620, 939]);
  assert.deepEqual(where({ x: "middle", y: "bottom" }), [810, 939]);
  assert.deepEqual(where({ x: "near", y: "near" }), [1620, 0]);
  const panel = { width: 352, height: 640 };
  assert.deepEqual(where({ x: "right", y: "bottom" }, panel), [1568, 400]);
  assert.deepEqual(where({ x: "right", y: "middle" }, panel), [1568, 400]);
  assert.deepEqual(where({ x: "left", y: "top" }, panel), [0, 0]);
  // Aside is away from the pointer.
  assert.deepEqual(where({ x: "aside" }, rest, { x: 1500, y: 9 }), [0, 0]);
  assert.deepEqual(where({ x: "aside" }, rest, { x: 200, y: 9 }), [1620, 0]);
});
test("a place Potato moved to survives a panel, and dragging takes over", () => {
  const desk = { x: -1440, y: 30, width: 1440, height: 850 };
  const rest = { width: 300, height: 101 };
  const bar = new BarBounds();
  bar.place(desk, null, rest);
  const at = bar.send(desk, { x: "right", y: "bottom" }, rest);
  assert.deepEqual(at, { x: -300, y: 779, ...rest });
  assert.equal(bar.anchor().center, -150);
  bar.place(desk, at, { width: 352, height: 500 });
  assert.deepEqual(bar.place(desk, bar.goal(), rest), at);
  const dragged = bar.place(desk, { x: -900, y: 200, ...rest }, rest);
  assert.deepEqual(dragged, { x: -900, y: 200, ...rest });
  assert.equal(bar.anchor().center, -750);
});
