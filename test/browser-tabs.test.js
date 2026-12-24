const test = require("node:test");
const assert = require("node:assert/strict");
const { local, validate } = require("../app/commands");
const {
  closeTabs,
  tabCommand,
  targets,
  browserName,
  moveTabPointer,
} = require("../app/browser-tabs");

test("English, Hindi and Hinglish requests distinguish tabs from windows", () => {
  for (const [phrase, text] of [
    ["close this tab", "current"],
    ["ye tab band kar de", "current"],
    ["इस टैब को बंद कर दो", "current"],
    ["baaki sab tabs band kar do", "others"],
    ["close all other tabs", "others"],
    ["सारे टैब बंद करो", "all"],
    ["close 3 tabs", "count:3"],
    ["तीन टैब बंद कर दो", "count:3"],
    ["youtube wala tab band kar do", "title:youtube"],
    ["close tab number 3", "index:3"],
    ["close the second tab", "index:2"],
    ["close tabs to the right", "right"],
    ["close the last tab", "last"],
  ]) {
    for (const platform of ["win32", "darwin"])
      assert.deepEqual(
        local(phrase, "auto", platform),
        { action: "close_tab", text },
        phrase,
      );
  }
  assert.equal(
    local("chrome band kar do", "auto", "win32").action,
    "close_window",
  );
  assert.equal(
    local("chrome ke sabhi tabs band kar do", "auto", "win32").browser,
    "chrome",
  );
  for (const phrase of [
    "type close this tab",
    "don't close tabs",
    "tab mat band karo",
    "close tab and open gmail",
    "close all tabs except Gmail",
  ])
    assert.notEqual(local(phrase, "auto", "win32")?.action, "close_tab");
  assert.equal(browserName("chrome.exe"), "chrome");
  assert.deepEqual(local("close all Chrome tabs", "auto", "win32"), {
    action: "close_tab",
    text: "all",
    browser: "chrome",
  });
  assert.equal(browserName("com.google.Chrome"), "chrome");
  assert.equal(browserName("notepad.exe"), undefined);
});

test("close chords never enable arbitrary function keys", () => {
  assert.deepEqual(validate([{ action: "press", text: "Control + F4" }]), [
    { action: "close_tab", text: "current" },
  ]);
  for (const text of [
    "count:0",
    "index:-1",
    "title:",
    "all and click",
    "__proto__",
  ])
    assert.throws(() => validate([{ action: "close_tab", text }]));
  assert.throws(() => validate([{ action: "press", text: "alt+f4" }]));
});
function strip() {
  return ["Inbox", "Potato", "Inbox", "Docs"].map((name, id) => ({
    name,
    id: String(id),
    selected: id === 1,
    close: [10 + id * 50, 12],
    header: [id * 50, 12],
  }));
}
test("only unique titles and valid ranges can close tabs", () => {
  const tabs = strip();
  const ids = (q) => targets(tabs, q).map((t) => t.id);
  assert.deepEqual(ids("title:potato"), ["1"]);
  assert.deepEqual(ids("index:2"), ["1"]);
  assert.deepEqual(ids("others"), ["2", "3", "0"]);
  assert.deepEqual(ids("count:2"), ["1", "2"]);
  assert.deepEqual(ids("right"), ["3", "2"]);
  assert.deepEqual(ids("left"), ["0"]);
  for (const q of ["count:6", "index:8", "title:inbox", "title:missing"])
    assert.throws(() => ids(q));
});
function fixture() {
  const state = { window: "browser", tabs: strip() };
  const clicks = [];
  const options = {
    reader: { read: () => structuredClone(state) },
    check() {},
    move() {},
    click: ([x]) => {
      const t = state.tabs.find(
        (item) => item.close?.[0] === x || item.header[0] === x,
      );
      clicks.push(t.id);
      if (t.header[0] === x) {
        state.tabs.forEach((item) => (item.selected = item === t));
        t.close = [x + 12, 12];
      } else {
        state.tabs.splice(state.tabs.indexOf(t), 1);
        state.tabs.forEach((item, i) => (item.close = [10 + i * 50, 12]));
      }
    },
  };
  return { options, state, clicks };
}
test("closing others follows identities after the strip shifts", async () => {
  const { options, clicks, state } = fixture();
  assert.equal(await closeTabs({ text: "others" }, options), "Closed 3 tabs");
  assert.deepEqual(clicks, ["2", "3", "0"]);
  assert.equal(state.tabs[0].id, "1");
});
test("a narrow tab is selected and its X is looked up again", async () => {
  const { options, clicks, state } = fixture();
  state.tabs[3].close = null;
  await closeTabs({ text: "last" }, options);
  assert.deepEqual(clicks, ["3", "3"]);
  assert.equal(state.tabs.length, 3);
});
test("a layout change triggers a fresh move, never a stale click", async () => {
  const { options, clicks, state } = fixture();
  let moves = 0;
  options.move = () => {
    if (!moves++) state.tabs[1].close = [83, 12];
  };
  await closeTabs({ text: "current" }, options);
  assert.equal(moves, 2);
  assert.deepEqual(clicks, ["1"]);
});
test("a window switch, a blocked button or cancellation prevents input", async () => {
  const { options, clicks, state } = fixture();
  options.move = () => {
    state.window = "different";
  };
  await assert.rejects(closeTabs({ text: "current" }, options), /changed/);
  state.tabs[1].close = null;
  await assert.rejects(closeTabs({ text: "current" }, options), /visible/);
  options.check = () => {
    throw Error("Cancelled");
  };
  await assert.rejects(closeTabs({ text: "all" }, options), /Cancelled/);
  assert.deepEqual(clicks, []);
});
test("closing the last tab is done when its window is gone", async () => {
  const { options, state } = fixture();
  state.tabs = [state.tabs.find((t) => t.selected)];
  let closing = false,
    looks = 0;
  options.delay = async () => {};
  options.click = () => {
    closing = true;
  };
  // The window fades out: it is no longer in front, but not gone yet either.
  options.check = () => {
    if (closing) throw Error("Browser focus changed. Stopped.");
  };
  options.windowClosed = () => closing && ++looks > 6;
  assert.equal(await closeTabs({ text: "current" }, options), "Closed 1 tab");
});
test("a tab bar that is missing for a moment after the click is no failure", async () => {
  const { options, state } = fixture();
  const { read } = options.reader;
  let empty = 0;
  const { click } = options;
  options.delay = async () => {};
  options.click = (point) => {
    click(point);
    empty = 4;
  };
  options.reader.read = () => (empty-- > 0 ? null : read());
  assert.equal(await closeTabs({ text: "current" }, options), "Closed 1 tab");
  assert.equal(state.tabs.length, 3);
});
test("without a reachable X the browser's own key closes the current tab once", async () => {
  const { options, state, clicks } = fixture();
  let keys = 0;
  options.shortcut = async () => {
    keys++;
    return "Closed 1 tab";
  };
  state.tabs[1].close = null;
  assert.equal(await closeTabs({ text: "current" }, options), "Closed 1 tab");
  // In full screen there is no tab bar at all.
  options.reader.read = () => ({ window: "browser", tabs: [] });
  assert.equal(await closeTabs({ text: "current" }, options), "Closed 1 tab");
  assert.equal(keys, 2);
  // Other tabs can't be closed with that key.
  await assert.rejects(closeTabs({ text: "others" }, options), /tab bar/);
  // After a click the key would close a second tab.
  const second = fixture();
  second.options.delay = async () => {};
  second.options.shortcut = options.shortcut;
  second.options.click = () => {};
  await assert.rejects(
    closeTabs({ text: "current" }, second.options),
    (error) => error.clicked && /still looks open/.test(error.message),
  );
  assert.equal(keys, 2);
  assert.deepEqual(clicks, []);
});
test("a tab that could not be closed may be tried again, a closed one not", () => {
  const { Attempts } = require("../app/evidence");
  const attempts = new Attempts();
  const step = { action: "close_tab", text: "current" };
  attempts.claim(step);
  attempts.release();
  attempts.claim(step);
  assert.throws(() => attempts.claim(step), /Duplicate/);
  // It ends without "I couldn't confirm the last action".
  assert.equal(attempts.unknown, false);
});
test("the current tab in Chrome is understood", () => {
  for (const [text, browser] of [
    ["close the current tab in chrome", "chrome"],
    ["close this tab in google chrome", "chrome"],
    ["close the current tab", undefined],
  ])
    assert.deepEqual(tabCommand(text), {
      action: "close_tab",
      text: "current",
      ...(browser && { browser }),
    });
});
test("an unsaved work dialog never causes repeat input", async () => {
  const { options } = fixture();
  let clicks = 0;
  options.click = () => {
    clicks++;
  };
  await assert.rejects(closeTabs({ text: "all" }, options), /not repeated/);
  assert.equal(clicks, 1);
});
test("fast movement takes at most seven frames and ends on the button", async () => {
  const points = [];
  const end = { x: 1532, y: 13 };
  await moveTabPointer(
    { x: 10, y: 950 },
    end,
    () => {},
    (p) => points.push(p),
  );
  assert.equal(points.length, 7);
  assert.deepEqual(points.at(-1), end);
});
