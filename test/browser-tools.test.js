const test = require("node:test");
const assert = require("node:assert/strict");
const { browserPage, innerURL, openInner } = require("../app/browser-pages");
const { toolsRequest, openTools } = require("../app/browser-tools");
const { validate } = require("../app/commands");
const { desktopRequest } = require("../app/desktop-voice");
const { planRequest } = require("../app/task-plan");
const windows = { skip: process.platform !== "win32" };

test("each browser opens its own address for the same page", () => {
  for (const [text, browser, url] of [
    ["open extensions in chrome", "chrome", "chrome://extensions/"],
    ["open edge extensions", "edge", "edge://extensions/"],
    ["open brave settings", "brave", "brave://settings/"],
    ["open settings in firefox", "firefox", "about:preferences"],
    ["open extensions in mozilla firefox", "firefox", "about:addons"],
    ["open chrome and go to settings", "chrome", "chrome://settings/"],
    [
      "show saved passwords in edge",
      "edge",
      "edge://settings/autofill/passwords",
    ],
    ["open privacy settings in chrome", "chrome", "chrome://settings/privacy"],
    ["chrome ki settings kholo", "chrome", "chrome://settings/"],
    ["open zoom settings in chrome", "chrome", "chrome://settings/appearance"],
  ]) {
    const page = browserPage(text);
    assert.equal(page?.browser, browser, text);
    assert.equal(page.url, url, text);
  }
});
test("other settings and longer requests are left alone", () => {
  for (const text of [
    "open settings",
    "open gmail settings in chrome",
    "open chrome",
    "open youtube in chrome",
    "clear browsing data in edge",
    "delete history in chrome",
    "open chrome extensions and turn off adblock",
  ])
    assert.equal(browserPage(text), undefined, text);
});
test("Inspect, the Console and the panels are understood", windows, () => {
  const spoken = (text) => planRequest(text) || desktopRequest(text);
  for (const [text, panel, browser] of [
    ["open inspect", "elements"],
    ["right click and open inspect", "elements"],
    ["Right click, open inspect and go to console", "console"],
    ["open the console in edge", "console", "edge"],
    ["open network tab in developer tools", "network"],
    ["take a full page screenshot", "screenshot"],
  ]) {
    const task = spoken(text);
    assert.equal(task?.tools?.panel, panel, text);
    assert.equal(task.browser, browser, text);
  }
  assert.equal(spoken("right click on save").kind, "target");
  for (const text of [
    "open memory",
    "open network",
    "open inspect and go to console and run document.title",
  ])
    assert.equal(toolsRequest(text), undefined, text);
});
test("a console command is one line and counts as running a command", () => {
  const [step] = validate([
    { action: "console", text: " document.title ", effect: "none" },
  ]);
  assert.deepEqual([step.text, step.effect], ["document.title", "run"]);
  assert.throws(() => validate([{ action: "console", text: "a()\nb()" }]));
  assert.throws(() => validate([{ action: "console" }]));
});

// A desktop with one browser. `sent` is everything that reached it.
function desk(browser = "chrome", more = {}) {
  const sent = [];
  let where = "page",
    typed = "",
    panel = "console",
    title = "Some page";
  const d = {
    sent,
    front: () => ({ browser, handle: 1 }),
    bring: async () => false,
    title: () => title,
    empty: (name) => /^New Tab/.test(name),
    delay: async () => {},
    read: async (probe) => {
      if (probe === "address")
        return { address: where === "address" ? "bar" : null };
      if (where !== "console" && where !== "menu") return { tools: null };
      return {
        tools: {
          id: where,
          field: true,
          name: where === "console" ? "Console prompt" : "Quick open prompt",
          value: more.garble ? "x" + typed : typed,
          tabs: [panel.replace(/^./, (c) => c.toUpperCase())],
        },
      };
    },
    chord: async (keys) => {
      sent.push(keys);
      if (keys === "ctrl+shift+j" || keys === "ctrl+shift+k")
        where = more.blocked ? "page" : "console";
      if (keys === "ctrl+shift+p") [where, typed] = ["menu", ""];
      if (keys === "ctrl+t" || keys === "ctrl+l") where = "address";
      if (keys === "delete" && where === "console") typed = "";
      if (keys === "enter" && where === "menu") {
        const downs = sent
          .slice(sent.lastIndexOf("ctrl+shift+p"))
          .filter((k) => k === "down").length;
        const name = typed.replace("Show ", "").toLowerCase();
        panel = downs === (more.at || 0) ? name : "other";
        where = "console";
      }
      if (keys === "enter" && where === "address" && !more.stuck)
        title = "Extensions";
    },
    type: async (text) => {
      sent.push("type " + text);
      typed += text;
    },
  };
  return d;
}
test("a page opens in a new tab, or in an empty one", async () => {
  const task = browserPage("open extensions in chrome");
  const d = desk();
  assert.equal(await openInner(task, d), "Opened Chrome extensions.");
  assert.deepEqual(d.sent, [
    "ctrl+t",
    "type chrome://extensions/",
    "delete",
    "enter",
  ]);
  const empty = desk();
  const title = empty.title;
  empty.title = () => (title() === "Some page" ? "New Tab" : title());
  await openInner(task, empty);
  assert.equal(empty.sent[0], "ctrl+l");
  await assert.rejects(
    openInner(task, desk("chrome", { stuck: true })),
    /did not open/,
  );
  await assert.rejects(openInner(task, desk("edge")), /to the front/);
  assert.equal(innerURL({ chrome: "dino/" }, "firefox"), undefined);
});
test("a command runs once, and only in the Console itself", async () => {
  const run = (code) => ({ tools: { panel: "console", code } });
  const d = desk();
  assert.match(
    await openTools(run("document.title"), d),
    /^Ran the command once/,
  );
  assert.deepEqual(d.sent, [
    "ctrl+shift+j",
    "ctrl+a",
    "delete",
    "type document.title",
    "enter",
  ]);
  const fox = desk("firefox");
  await openTools(run("document.title"), fox);
  assert.deepEqual(fox.sent.slice(-2), ["type document.title;", "enter"]);
  // The keyboard is still on the website: nothing may be typed there.
  const page = desk("chrome", { blocked: true });
  await assert.rejects(openTools(run("alert(1)"), page), /couldn't confirm/);
  assert.deepEqual(page.sent, ["ctrl+shift+j"]);
  const garbled = desk("chrome", { garble: true });
  await assert.rejects(openTools(run("alert(1)"), garbled), /Nothing was run/);
  assert.ok(!garbled.sent.includes("enter"));
});
test("a panel counts as open only when it is showing", async () => {
  const network = { tools: { panel: "network" } };
  assert.match(
    await openTools(network, desk()),
    /Opened the network panel in Chrome/,
  );
  // The right line of the menu is not always the first.
  assert.match(await openTools(network, desk("edge", { at: 2 })), /in Edge/);
  assert.match(await openTools(network, desk("chrome", { at: 1 })), /network/);
  await assert.rejects(
    openTools(network, desk("chrome", { at: 9 })),
    /couldn't confirm/,
  );
});
test("the Windows helper compiles, starts and answers", windows, async () => {
  const { spawn } = require("node:child_process");
  const source = require("node:fs").readFileSync(
    require.resolve("../app/controls/windows"),
    "utf8",
  );
  const from = source.indexOf("String.raw`") + 11;
  const script = source.slice(from, source.indexOf("\n`;", from)) + "\n";
  // Windows takes at most 32,767 characters, and each quote needs one more.
  assert.ok(script.length + script.split('"').length < 32000);
  const child = spawn(
    "powershell.exe",
    ["-NoLogo", "-NoProfile", "-NonInteractive", "-Mta", "-Command", script],
    { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] },
  );
  const answer = await new Promise((resolve) => {
    child.stdout.once("data", (data) => resolve(String(data).trim()));
    child.once("exit", (code) => resolve("exit " + code));
    child.stdin.write('{"self":1,"tabs":true,"probe":"tools"}\n');
  });
  child.kill();
  // "null" is an answer too: no window may be in front while this runs.
  assert.ok(answer === "null" || JSON.parse(answer).window, answer);
});
test("pressing Delete in a browser never stops Potato itself", async () => {
  const { StopKey } = require("../app/stop-key");
  const { chords } = require("../app/app-keys");
  const main = require("node:fs").readFileSync(
    require.resolve("../app/main"),
    "utf8",
  );
  const code = /async function pressChord\([\s\S]*?\n}\n/.exec(main)[0];
  const taken = new Map();
  const sent = [];
  let stops = 0;
  const stopper = new StopKey({
    shortcuts: {
      isRegistered: (key) => taken.has(key),
      register: (key, run) => !!taken.set(key, run),
      unregister: (key) => taken.delete(key),
    },
    active: () => true,
    stop: () => stops++,
    key: { key: "Delete", press: "delete", name: "Delete" },
  });
  stopper.sync();
  const driver = {
    active: () => 1,
    typing: () => false,
    // Windows gives a key that is taken to Potato, not to the app in front.
    key: (code, down) => {
      if (!down) return;
      if (code === 46 && taken.has("Delete")) taken.get("Delete")();
      else sent.push(code);
    },
  };
  const press = Function(
    "driver",
    "chords",
    "stopper",
    "delay",
    code + "return pressChord;",
  )(driver, chords, stopper, async () => {});
  await press("ctrl+a delete enter");
  assert.equal(stops, 0);
  assert.deepEqual(sent, [17, 65, 46, 13]);
  // The person's own Delete still stops it afterwards.
  assert.ok(taken.has("Delete"));
});
