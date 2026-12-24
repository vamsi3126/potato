const test = require("node:test");
const assert = require("node:assert/strict");
const { mouthPath, shape, towards, visemes } = require("../app/living-potato");

test("the eyes look at the screen from every side of it", () => {
  const area = { x: 0, y: 0, width: 1536, height: 816 };
  const from = (x, y) => {
    const to = towards({ x, y }, area);
    return [to.x, to.y].map((v) => Math.round(v * 10) / 10 + 0);
  };
  assert.deepEqual(from(768, 30), [0, 1], "down from the top");
  assert.deepEqual(from(768, 790), [0, -1], "up from the bottom");
  assert.deepEqual(from(1500, 408), [-1, 0], "left from the right");
  assert.deepEqual(from(30, 408), [1, 0], "right from the left");
  assert.deepEqual(from(1500, 30), [-1, 1], "down and left from a corner");
  // A second display starts somewhere else.
  assert.equal(towards({ x: 2300, y: 30 }, { ...area, x: 1536 }).x < 0.1, true);
});

test("the mouth is shut in silence and opens with the sound", () => {
  const tone = (hz, loud) => {
    const samples = Float32Array.from(
      { length: 512 },
      (_, i) => loud * Math.sin((2 * Math.PI * hz * i) / 48000),
    );
    const bins = new Uint8Array(256);
    if (loud) bins[Math.round(hz / 93.75)] = 230;
    return shape(samples, bins);
  };
  assert.equal(tone(200, 0)[0], 0);
  assert.ok(tone(300, 0.02)[0] < tone(300, 0.2)[0]);
  assert.ok(tone(400, 0.2)[1] > tone(2000, 0.2)[1], "deep sounds are round");
  assert.equal(visemes.length, 22);
  assert.equal(visemes[21][0], 0, "p, b and m close the lips");
  assert.notEqual(mouthPath(1, 0), mouthPath(1, 1));
  assert.ok(!mouthPath(0.5, 0.5).includes("NaN"));
});
