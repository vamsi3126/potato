const test = require("node:test");
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
const { Visibility, watchActiveWindow } = require("../app/visibility");

function fakeWindow() {
  let destroyed = false;
  let visible = true;
  let focused = false;
  const assertAlive = () => {
    if (destroyed) throw new TypeError("Object has been destroyed");
  };
  return {
    isDestroyed: () => destroyed,
    isVisible: () => {
      assertAlive();
      return visible;
    },
    isFocused: () => {
      assertAlive();
      return focused;
    },
    getBounds: () => {
      assertAlive();
      return { x: 0, y: 0, width: 480, height: 94 };
    },
    hide: () => {
      assertAlive();
      visible = false;
    },
    showInactive: () => {
      assertAlive();
      visible = true;
    },
    setFocused: (value) => {
      focused = value;
    },
    destroy: () => {
      destroyed = true;
    },
  };
}

test("Windows first paint after voice startup keeps the target focused", () => {
  const win = fakeWindow();
  const visibility = new Visibility(win);
  win.hide();
  visibility.showOnReady(assert.fail, true, "win32");
  assert.ok(win.isVisible());
  assert.ok(!win.isFocused());
  assert.ok(visibility.park());
  visibility.restore();
  win.setFocused(true);
  assert.equal(visibility.park(), false);
});

test("first paint never reveals a Windows bar already parked for capture", () => {
  const win = fakeWindow();
  const visibility = new Visibility(win);
  assert.ok(visibility.park());
  visibility.showOnReady(assert.fail, true, "win32");
  assert.ok(!win.isVisible());
  visibility.restore();
  assert.ok(win.isVisible());
});

test("ordinary Windows launches and other platforms still activate the bar", () => {
  for (const [platform, listening] of [
    ["win32", false],
    ["darwin", true],
    ["linux", true],
  ]) {
    const win = fakeWindow();
    const visibility = new Visibility(win);
    visibility.showOnReady(() => win.setFocused(true), listening, platform);
    assert.ok(win.isFocused());
  }
});

test("review reveals only a parked bar and preserves focus takeover", () => {
  const win = fakeWindow();
  const visibility = new Visibility(win);
  win.hide();
  visibility.review(true);
  assert.equal(win.isVisible(), false);
  win.showInactive();
  visibility.review(false);
  assert.equal(win.isVisible(), true);
  assert(visibility.park());
  visibility.review(true);
  assert(win.isVisible());
  assert(!win.isFocused());
  visibility.review(false);
  assert(!win.isVisible());
  visibility.review(true);
  win.setFocused(true);
  visibility.review(false);
  assert(win.isVisible());
  assert(win.isFocused());
  win.destroy();
  assert.doesNotThrow(() => visibility.review(false));
});

test("Visibility.park ignores a destroyed window instead of throwing", () => {
  const win = fakeWindow();
  const visibility = new Visibility(win);
  assert.equal(visibility.park(), true);
  visibility.restore();
  win.destroy();
  assert.equal(visibility.park(), false);
  assert.doesNotThrow(() => visibility.restore());
});

test("watchActiveWindow polls unfocused live windows and stops safely on destroy or stop()", async () => {
  const win = fakeWindow();
  let reads = 0;
  const stop = watchActiveWindow(
    win,
    () => {
      reads++;
    },
    10,
  );
  await delay(35);
  assert.ok(reads >= 1);

  win.setFocused(true);
  const whileFocused = reads;
  await delay(30);
  assert.equal(reads, whileFocused);

  win.setFocused(false);
  win.destroy();
  await delay(30);
  assert.equal(reads, whileFocused);
  stop();
});

test("watchActiveWindow cleanup stops polling immediately", async () => {
  const win = fakeWindow();
  let reads = 0;
  const stop = watchActiveWindow(
    win,
    () => {
      reads++;
    },
    10,
  );
  stop();
  await delay(30);
  assert.equal(reads, 0);
});
test("on Windows the island stays in sight while Potato works", async () => {
  const win = fakeWindow();
  const seen = [];
  win.setContentProtection = (on) => seen.push(on ? "unseen" : "seen");
  win.setIgnoreMouseEvents = (on) => seen.push(on ? "through" : "solid");
  let at = { x: 900, y: 500 },
    acting = false;
  const visibility = new Visibility(win, {
    stay: true,
    cursor: () => at,
    acting: () => acting,
  });
  assert.equal(visibility.park(), true);
  assert.ok(win.isVisible() && visibility.parked);
  assert.deepEqual(seen, ["unseen", "through"]);
  // Asked again before a click, nothing has to change.
  assert.equal(visibility.park({ x: 5, y: 5 }), false);
  // The person's pointer makes Stop clickable. Potato's own never does.
  at = { x: 20, y: 20 };
  await delay(200);
  assert.equal(seen.at(-1), "solid");
  acting = true;
  await delay(200);
  assert.equal(seen.at(-1), "through");
  acting = false;
  await delay(200);
  assert.equal(seen.at(-1), "through");
  visibility.restore();
  assert.ok(win.isVisible() && !visibility.parked);
  assert.deepEqual(seen.slice(-2), ["solid", "seen"]);
  // Closed by hand in the meantime, it isn't brought back.
  visibility.park();
  win.hide();
  visibility.restore();
  assert.ok(!win.isVisible());
});
