const test = require("node:test");
const assert = require("node:assert/strict");
const { DotCursor, draw, sizes } = require("../app/dot-cursor");

const at = (pixels, size, x, y) => [
  ...pixels.subarray((y * size + x) * 4, (y * size + x) * 4 + 4),
];
test("the pointer is a dot in the theme's color with a white edge", () => {
  const pixels = draw("#2457d6", 33, false, 14);
  assert.equal(pixels.length, 33 * 33 * 4);
  // Blue, green, red, alpha.
  assert.deepEqual(at(pixels, 33, 16, 16), [0xd6, 0x57, 0x24, 255]);
  assert.ok(
    at(pixels, 33, 16, 22).every((part) => part > 200),
    "white edge",
  );
  assert.equal(at(pixels, 33, 0, 0)[3], 0);
  // Links look different, but the same point is in the middle.
  const link = draw("#2457d6", 33, true, 14);
  assert.deepEqual(at(link, 33, 16, 16), [0xd6, 0x57, 0x24, 255]);
  assert.ok(at(link, 33, 16, 25)[2] < 90, "a ring in the same color");
  assert.equal(at(pixels, 33, 16, 25)[3], 0);
  // Every size fits the picture, links included.
  for (const wide of [sizes.least, sizes.normal, sizes.most]) {
    const big = draw("#2457d6", 33, true, wide);
    assert.ok(at(big, 33, 16, 16)[0] > 200);
    assert.ok(at(big, 33, 16, 0)[3] < 160);
    assert.equal(at(big, 33, 0, 0)[3], 0);
  }
});
test("the dot changes with the theme and gives the arrow back once", () => {
  const calls = [];
  const dot = new DotCursor({
    set: (id, pixels, size) => calls.push([id, size]),
    restore: () => calls.push("restore"),
  });
  dot.restore();
  assert.deepEqual(calls, []);
  dot.show("#1f4d3a", 1);
  dot.show("#1f4d3a", 1);
  assert.deepEqual(calls, [
    [32512, 33],
    [32649, 33],
  ]);
  dot.show("#d5b36a", 1.5);
  assert.deepEqual(calls.slice(2), [
    [32512, 49],
    [32649, 49],
  ]);
  dot.show("#d5b36a", 1.5, sizes.most);
  assert.equal(calls.length, 6, "a new size is a new pointer");
  dot.restore();
  dot.restore();
  assert.deepEqual(calls.slice(6), ["restore"]);
});
