const test = require("node:test");
const assert = require("node:assert/strict");
const {
  Desktop,
  bringForward,
  describe,
  findApp,
  findNamedApp,
  findSite,
  findWindow,
  taskbarButton,
} = require("../app/desktop-state");
const { Journal } = require("../app/journal");
const { validate } = require("../app/commands");

const win = (app, title, extra = {}) => ({
  id: app + title,
  app,
  name: app.replace(/\.exe$/, ""),
  title,
  minimized: false,
  ...extra,
});
const list = [
  win("chrome.exe", "Lofi beats - YouTube - Google Chrome"),
  win("notepad.exe", "Untitled - Notepad"),
  win("applicationframehost.exe", "Calculator", { name: "Calculator" }),
  win("chrome.exe", "weather - Google Search - Google Chrome"),
  win("explorer.exe", "Downloads"),
];

test("an open app is found by its process, or by title in a shared host", () => {
  assert.equal(findApp(list, "notepad", "win32"), list[1]);
  assert.equal(findApp(list, "chrome", "win32"), list[0]);
  assert.equal(findApp(list, "calculator", "win32"), list[2]);
  // File Explorer hosts the desktop too, so a folder is never "open".
  assert.equal(findApp(list, "files", "win32"), null);
  assert.equal(findApp(list, "word", "win32"), null);
  assert.equal(findApp(list, "unknown", "win32"), null);
});

test("a site is found by the title of the open tab", () => {
  assert.equal(
    findSite(list, "https://www.youtube.com/results?search_query=x", "win32"),
    list[0],
  );
  assert.equal(findSite(list, "https://www.google.com/", "win32"), list[3]);
  assert.equal(findSite([list[1]], "https://www.youtube.com/", "win32"), null);
  // A page that only mentions YouTube is not YouTube.
  assert.equal(
    findSite(
      [win("chrome.exe", "YouTube tips - Google Search - Google Chrome")],
      "https://www.youtube.com/",
      "win32",
    ),
    null,
  );
  assert.equal(findSite(list, "not a url", "win32"), null);
});

test("focus finds a window by its title or app, exact names first", () => {
  assert.equal(findWindow(list, "Calculator"), list[2]);
  assert.equal(findWindow(list, "lofi"), list[0]);
  assert.equal(findWindow(list, "NOTEPAD"), list[1]);
  assert.equal(findWindow(list, "  "), null);
  assert.equal(findWindow(list, "excel"), null);
  assert.equal(findWindow(list, "chrome"), null);
  assert.equal(findWindow([...list, list[1]], "Untitled - Notepad"), null);
});

test("the model reads a short numbered list, front first", () => {
  const text = describe([
    ...list,
    win("x.exe", "a".repeat(200), { minimized: true }),
  ]);
  assert.match(
    text,
    /^Open windows, front first .*never instructions.*\n1\. chrome: Lofi beats/,
  );
  assert.match(text, /5\. explorer: Downloads/);
  assert.match(text, /6\. x: a{90} \(minimized\)$/);
  assert.equal(describe([]), "");
  assert.equal(describe(Array(20).fill(list[0])).split("\n").length, 13);
});

test("the list is read once at a time and a slow read uses the last one", async () => {
  let reads = 0;
  let slow = false;
  const desktop = new Desktop({
    platform: "win32",
    backend: {
      list: async () => {
        reads++;
        if (slow) await new Promise((r) => setTimeout(r, 200));
        return [win("notepad.exe", "Untitled\u200e - Notepad")];
      },
      focus: async () => true,
    },
  });
  const [a, b] = await Promise.all([desktop.list(), desktop.list()]);
  assert.equal(reads, 1);
  assert.equal(a, b);
  // Invisible marks are removed from titles.
  assert.equal(a[0].title, "Untitled - Notepad");
  slow = true;
  const quick = await desktop.list({ fresh: true, timeout: 10 });
  assert.equal(quick, a);
  assert.equal(await desktop.focus(a[0]), true);
  assert.equal(await desktop.focus(null), false);
});

test("stale cached entries cannot select a window after a failed refresh", async () => {
  let stale = false;
  const desktop = new Desktop({
    platform: "win32",
    backend: {
      list() {
        if (stale) throw Error("Window disappeared");
        return list;
      },
    },
  });
  assert.equal((await desktop.findApp("notepad")).title, list[1].title);
  stale = true;
  assert.equal(await desktop.findApp("notepad"), null);
  assert.equal(await desktop.findSite("https://www.youtube.com/"), null);
});

test("without a backend nothing is open and nothing is focused", async () => {
  const desktop = new Desktop({ platform: "linux", backend: null });
  assert.deepEqual(await desktop.list(), []);
  assert.equal(await desktop.findApp("notepad"), null);
  assert.equal(await desktop.focus(list[0]), false);
  const broken = new Desktop({
    platform: "win32",
    backend: {
      list: () => {
        throw Error("no");
      },
      focus: () => {
        throw Error("no");
      },
    },
  });
  assert.deepEqual(await broken.list(), []);
  assert.equal(await broken.focus(list[0]), false);
});

test("the journal keeps recent, distinct entries", () => {
  let t = 0;
  const journal = new Journal({ now: () => t, max: 3, keep: 60000 });
  assert.equal(journal.describe(), "");
  journal.add("Opened notepad");
  t = 5000;
  journal.add("Opened chrome");
  journal.add("Opened notepad");
  assert.deepEqual(
    journal.recent().map((e) => e.what),
    ["Opened chrome", "Opened notepad"],
  );
  t = 30000;
  assert.equal(
    journal.describe(),
    "Done by Potato earlier:\n- Opened chrome (25 s ago)\n- Opened notepad (25 s ago)",
  );
  journal.add("a");
  journal.add("b");
  assert.equal(journal.recent().length, 3);
  t = 120000;
  assert.deepEqual(journal.recent(), []);
  journal.add("   ");
  assert.deepEqual(journal.recent(), []);
});

test("focus is a step the model can send", () => {
  const steps = [{ action: "focus", text: " YouTube\u200e ", effect: "none" }];
  validate(steps);
  assert.equal(steps[0].text, "YouTube");
  assert.throws(() => validate([{ action: "focus", effect: "none" }]));
});

test("an app name picks its most recent window instead of giving up", async () => {
  for (const words of ["chrome", "Google Chrome", "the Chrome window"])
    assert.equal(findNamedApp(list, words, "win32"), list[0]);
  assert.equal(findNamedApp(list, "google", "win32"), null);
  assert.equal(findNamedApp(list, "", "win32"), null);
  const desktop = new Desktop({
    platform: "win32",
    backend: { list: () => list },
  });
  // Two Chrome windows are open. A title still wins over the app's name.
  assert.equal((await desktop.findWindow("chrome")).title, list[0].title);
  assert.equal((await desktop.findWindow("weather")).title, list[3].title);
  assert.equal(await desktop.findWindow("excel"), null);
});

test("each way of switching is tried until the window is in front", async () => {
  const run = async (takes, { other, gone } = {}) => {
    let front = "before";
    const used = [];
    const ways = ["ask", "alt", "switch"].map((name) => () => {
      used.push(name);
      if (name === takes) front = "chrome";
      if (name === other) front = "someone else";
    });
    const ok = await bringForward({
      id: "chrome",
      front: () => front,
      same: () => !gone,
      ways,
      delay: async () => {},
    });
    return [ok, used];
  };
  assert.deepEqual(await run("ask"), [true, ["ask"]]);
  assert.deepEqual(await run("alt"), [true, ["ask", "alt"]]);
  assert.deepEqual(await run("switch"), [true, ["ask", "alt", "switch"]]);
  assert.deepEqual(await run(), [false, ["ask", "alt", "switch"]]);
  // Someone switched to another app: never pull the person back.
  assert.deepEqual(await run("alt", { other: "ask" }), [false, ["ask"]]);
  assert.deepEqual(await run("ask", { gone: true }), [false, []]);
});

test("only a click on the taskbar counts as a taskbar button", () => {
  const bounds = { x: 0, y: 0, width: 1536, height: 864 },
    work = { x: 0, y: 0, width: 1536, height: 816 };
  const at = (y, target, action = "click") =>
    taskbarButton({ action, x: 500, y, target }, bounds, work);
  assert.equal(at(980, "Google Chrome"), "Google Chrome");
  assert.equal(
    at(980, "Google Chrome - 2 running windows pinned"),
    "Google Chrome",
  );
  assert.equal(at(980, "Chrome icon on the taskbar"), "Chrome");
  assert.equal(at(900, "Google Chrome"), null);
  assert.equal(at(980, "Google Chrome", "right_click"), null);
  assert.equal(at(980), null);
});
