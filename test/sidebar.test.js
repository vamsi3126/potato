const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const {
  Sidebar,
  placeOf,
  boundsFor,
  placeAt,
  widths,
} = require("../app/sidebar");
const { Snip, region } = require("../app/snip");

const area = { x: 0, y: 0, width: 1536, height: 816 };
const inside = (b) =>
  b.x >= area.x &&
  b.y >= area.y &&
  b.x + b.width <= area.width &&
  b.y + b.height <= area.height;

function ipcMock() {
  const ipc = new EventEmitter();
  ipc.calls = {};
  ipc.handle = (name, fn) => (ipc.calls[name] = fn);
  return ipc;
}
function windowMock() {
  const win = new EventEmitter();
  win.webContents = { sent: [], send: (...a) => win.webContents.sent.push(a) };
  win.webContents.isLoading = () => false;
  win.isDestroyed = () => !!win.gone;
  win.destroy = () => (win.gone = true);
  win.isVisible = () => !!win.shown;
  win.showInactive = win.show = () => (win.shown = true);
  win.hide = () => (win.shown = false);
  win.focus = () => {};
  win.setBounds = (b) => (win.bounds = b);
  return win;
}
function setup() {
  const ipc = ipcMock();
  const s = { ipc, wanted: true, pressed: [] };
  s.bar = new Sidebar({
    ipc,
    open: (bounds) => {
      s.win = windowMock();
      s.win.bounds = bounds;
      return s.win;
    },
    area: () => area,
    wanted: () => s.wanted,
    load: () => s.saved,
    save: (place) => (s.saved = place),
    press: (name) => s.pressed.push(name),
    menu: () => {},
    labels: () => ({}),
  });
  s.bar.sync();
  s.win.emit("ready-to-show");
  s.pull = (kind, x, y) => {
    ipc.emit("sidebar:pull", { sender: s.win.webContents }, kind, x, y);
    return s.win.bounds;
  };
  s.drop = () => ipc.emit("sidebar:drop", { sender: s.win.webContents });
  return s;
}

test("the side bar starts small at the bottom right and hides for the big bar", () => {
  const s = setup();
  assert.ok(s.win.shown);
  assert.deepEqual(s.win.bounds, { x: 1480, y: 618, width: 56, height: 174 });
  s.wanted = false;
  s.bar.sync();
  assert.ok(!s.win.shown);
});

test("its corner resizes it from a centimeter to the whole screen height", () => {
  const s = setup();
  const small = s.pull("size", 400, 400);
  assert.equal(small.width, widths.least);
  assert.equal(small.y + small.height, 792, "the bottom stays in place");
  const big = s.pull("size", -3000, -3000);
  assert.ok(inside(big), JSON.stringify(big));
  assert.ok(big.height >= area.height - 4);
  assert.equal(big.x + big.width, area.width);
  s.drop();
  assert.equal(s.saved.width, big.width);
  assert.deepEqual(s.win.bounds.width, big.width);
});

test("it moves to the nearer side and comes back there", () => {
  const s = setup();
  assert.ok(inside(s.pull("move", -5000, -5000)));
  s.drop();
  assert.equal(s.saved.side, "left");
  assert.equal(s.win.bounds.x, 0);
  const spot = { x: 0, y: 300, width: 56, height: 174 };
  assert.deepEqual(boundsFor(area, placeAt(area, spot)), spot);
  // Pulled away from the left edge it grows too.
  assert.ok(s.pull("size", 60, 0).width > 100);
});

test("a broken setting or a smaller screen still gives a usable bar", () => {
  for (const wrong of [
    null,
    5,
    { width: "9", side: 3, down: NaN },
    { off: true },
  ])
    assert.deepEqual(placeOf(wrong), { width: 56, side: "right", down: 1 });
  const low = { x: 0, y: 0, width: 800, height: 400 };
  const b = boundsFor(low, placeOf({ width: 5000 }));
  assert.ok(b.height <= 400 && b.y >= 0);
});

test("only the side bar's own page can press its buttons", () => {
  const s = setup();
  s.ipc.emit("sidebar:press", { sender: {} }, "video");
  s.ipc.emit("sidebar:press", { sender: s.win.webContents }, "quit");
  s.ipc.emit("sidebar:press", { sender: s.win.webContents }, "video");
  assert.deepEqual(s.pressed, ["video"]);
});

test("a snip returns the chosen part, or nothing when it is cancelled", async () => {
  const ipc = ipcMock();
  let win;
  const picture = {
    isEmpty: () => false,
    getSize: () => ({ width: 1920, height: 1080 }),
    toJPEG: () => Buffer.from("x"),
    crop: (part) => part,
  };
  const snip = new Snip({
    ipc,
    grab: async () => picture,
    open: () => (win = windowMock()),
  });
  const run = async (box) => {
    const result = snip.choose({}, "hint");
    await new Promise(setImmediate);
    assert.equal(await snip.choose({}, "again"), null, "one at a time");
    ipc.emit("snip:done", { sender: win.webContents }, box);
    return result;
  };
  assert.deepEqual(await run({ x: 0.5, y: 0.5, w: 0.25, h: 0.1 }), {
    x: 960,
    y: 540,
    width: 480,
    height: 108,
  });
  assert.equal(await run(null), null);
  assert.equal(await run({ x: -1, y: 0, w: 1, h: 1 }), null);
  assert.ok(win.gone && !snip.active);
  assert.deepEqual(
    region({ x: 1, y: 1, w: 0, h: 0 }, { width: 10, height: 10 }),
    {
      x: 9,
      y: 9,
      width: 1,
      height: 1,
    },
  );
});
