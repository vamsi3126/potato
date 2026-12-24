const test = require("node:test");
const assert = require("node:assert/strict");
const { contrast, css, restore, shades, start } = require("../app/theme");
const { blockColor, blockCount } = require("../app/wave");

test("buttons start green on every background", () => {
  assert.equal(start, "#35c98a");
  for (const mode of ["light", "dark", "system"])
    assert.deepEqual(restore(mode, "", ""), { mode, color: start });
  assert.deepEqual(restore("", "", ""), { mode: "system", color: start });
});

test("a button color never changes the background the person chose", () => {
  assert.deepEqual(restore("light", "#101010", ""), {
    mode: "light",
    color: "#101010",
  });
  assert.doesNotMatch(css("#101010", false), /surface|--bg|--ink/);
});

test("a custom color from an older version keeps its color and background", () => {
  assert.deepEqual(restore("custom", "", "#3a0610"), {
    mode: "dark",
    color: "#3a0610",
  });
  assert.deepEqual(restore("custom", "", "#ffb0c8"), {
    mode: "light",
    color: "#ffb0c8",
  });
  // A color that was saved but not in use doesn't replace the green.
  assert.equal(restore("dark", "", "#1f4d3a").color, start);
});

test("any button color can be seen and read, by day and by night", () => {
  for (let i = 0; i < 4096; i += 7) {
    const color =
      "#" +
      [i >> 8, (i >> 4) & 15, i & 15]
        .map((n) => (n * 17).toString(16).padStart(2, "0"))
        .join("");
    for (const dark of [true, false]) {
      const { fill, on, text } = shades(color, dark);
      const page = dark ? "#000000" : "#ffffff";
      const key = dark ? "#333333" : "#dedede";
      assert.ok(contrast(fill, page) >= 1.95, color + " button");
      assert.ok(contrast(on, fill) >= 4.4, color + " words on a button");
      assert.ok(contrast(text, key) >= 4.5, color + " text");
    }
  }
});

test("the voice blocks run from green to pink and rise with the voice", () => {
  assert.equal(blockColor(0), "rgb(53,224,161)");
  assert.equal(blockColor(1), "rgb(255,61,129)");
  assert.equal(blockCount(1, 0, 1, 0), 1);
  assert.ok(blockCount(0, 8, 1, 500) > blockCount(0, 8, 0, 500));
});
