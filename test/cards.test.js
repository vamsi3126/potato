const test = require("node:test");
const assert = require("node:assert/strict");
const { onCard } = require("../app/controls/spoken");
const { controlMap, hints } = require("../app/controls/map");
const { identify } = require("../app/visual-target");
const { planRequest, unresolved } = require("../app/task-plan");
const { expectation, proves } = require("../app/evidence");
const windows = { skip: process.platform !== "win32" };

const bounds = { x: 0, y: 0, width: 1920, height: 1080 };
// The Extensions page of Chrome, as Windows reports it.
function extensions(on = [true, true, true]) {
  const controls = [];
  const add = (role, name, x, y, more = {}) =>
    controls.push({
      ...{ id: "id" + controls.length, role, name, x, y },
      ...{ width: 40, height: 20 },
      ...more,
    });
  add("switch", "Pin new extensions to Toolbar", 1487, 362, { selected: true });
  [
    ["Buyhatke: Price History & Tracker", "Track prices", 505, 650],
    ["Ghostery AdBlocker for Privacy", "Works with Netmirror", 1020, 650],
    ["Netmirror Extension", "3.20.14", 505, 950],
  ].forEach(([title, about, x, y], i) => {
    const near = [title, about];
    add("button", "Details", x + 20, y, { near });
    add("button", "Remove", x + 130, y, { near });
    add("switch", on[i] ? "On, extension enabled" : "Off", x + 440, y, {
      near,
      selected: on[i],
    });
  });
  return controlMap({ window: "chrome", controls }, bounds);
}
test("a switch is found by the title of its card", () => {
  const items = extensions();
  const find = (title) =>
    onCard(items, title, ["switch", "checkbox"]).map((c) => c.near?.[0]);
  for (const title of [
    "net mirror extension",
    "netmirror",
    "Netmirror Extension",
  ])
    assert.deepEqual(find(title), ["Netmirror Extension"], title);
  assert.deepEqual(find("the ghostery extension"), [
    "Ghostery AdBlocker for Privacy",
  ]);
  assert.deepEqual(find("buyhatke"), ["Buyhatke: Price History & Tracker"]);
  // Not a card: another extension, a part of a word, the page's own switch.
  for (const title of ["adobe", "net", "mirror", "pin", "extension"])
    assert.deepEqual(find(title), [], title);
  assert.deepEqual(
    onCard(items, "netmirror extension", ["button"], "details").map(
      (c) => c.near[0],
    ),
    ["Netmirror Extension"],
  );
  // Edge puts the title into the switch's name.
  const edge = [
    { role: "switch", name: "Turn on Ghostery AdBlocker" },
    { role: "switch", name: "Turn on Netmirror Extension" },
  ];
  assert.deepEqual(onCard(edge, "net mirror extension", ["switch"]), [edge[1]]);
  assert.match(
    hints(items),
    /On, extension enabled",\d+,\d+,"Netmirror Extension/,
  );
});
function guardFor(items) {
  return {
    signal: new AbortController().signal,
    activeWindow: () => "chrome",
    read: async () => "frame",
    observe: async () => {},
    observation: { map: Promise.resolve(items) },
    select: async (item) => (guardFor.selected = item),
    delay: async () => {},
  };
}
test("turning an extension off clicks only its own switch", async () => {
  const step = { action: "click", target: "net mirror extension" };
  const run = (items, desired) =>
    identify(
      guardFor(items),
      { label: "net mirror extension", desired },
      step,
      async () => {},
      true,
      () => {},
    );
  const items = extensions();
  const found = await run(items, false);
  const own = items.findLast((c) => c.role === "switch");
  assert.deepEqual([found.x, found.y, found.desired], [own.x, own.y, false]);
  // Already the way it was asked for: nothing is clicked.
  assert.equal(await run(extensions([true, true, false]), false), null);
  await assert.rejects(
    run(extensions().slice(0, 7), false),
    /uniquely identify/,
  );
});
test("a switch that is named after its state still counts as switched", () => {
  const items = extensions();
  const own = items.findLast((c) => c.role === "switch");
  const goal = expectation(
    { action: "click", x: own.x, y: own.y, target: own.name, desired: false },
    {},
    items,
  );
  assert.equal(goal.kind, "state");
  assert.equal(proves(goal, extensions([true, true, false])), true);
  assert.equal(proves(goal, extensions()), false);
});
test("requests about an extension are understood", windows, () => {
  for (const [text, desired, browser] of [
    ["turn off the net mirror extension", false],
    ["switch off netmirror extension", false],
    ["turn netmirror extension off", false],
    ["netmirror extension band karo", false],
    ["turn on netmirror extension in edge", true, "edge"],
  ]) {
    const task = planRequest(text);
    assert.equal(task?.desired, desired, text);
    assert.match(task.label, /^net ?mirror extension$/, text);
    assert.equal(task.browser, browser, text);
  }
  assert.equal(
    planRequest("open details of netmirror extension").button,
    "details",
  );
  assert.equal(planRequest("chrome band karo")?.desired, undefined);
  assert.match(unresolved, /couldn't verify/);
});
