const test = require("node:test");
const assert = require("node:assert/strict");
const { validate } = require("../app/commands");
const { Guard } = require("../app/controls/guard");
const { controlMap, aim, findLabel } = require("../app/controls/map");
const { Access } = require("../app/controls/platform");

// YouTube's header as Windows UI Automation reported it on a 1920 x 1200
// display at 150% scaling, in physical pixels.
const bounds = { x: 0, y: 0, width: 1920, height: 1200 };
const control = (n, role, name, x, y, width, height) => ({
  id: String(n).repeat(64),
  role,
  name,
  x,
  y,
  width,
  height,
});
const header = [
  control(1, "field", "Search", 515, 159, 773, 36),
  control(2, "button", "Search", 1294, 147, 96, 60),
  control(3, "button", "Search with your voice", 1414, 147, 60, 60),
  control(4, "button", "Create", 1573, 147, 155, 60),
  control(5, "button", "More actions", 600, 600, 60, 60),
  control(6, "button", "More actions", 780, 600, 60, 60),
];
const items = controlMap({ window: "w", controls: header }, bounds);
// Model coordinates are 0–1000 on each axis.
const at = (px, py, target) => ({
  action: "click",
  x: (px * 1000) / bounds.width,
  y: (py * 1000) / bounds.height,
  ...(target ? { target } : {}),
});
const pixels = (r) => ({
  x: Math.round((r.x * bounds.width) / 1000),
  y: Math.round((r.y * bounds.height) / 1000),
});

test("text fields are listed, and a named button still wins a label lookup", () => {
  assert.equal(items.length, header.length);
  assert.equal(items[0].role, "field");
  assert.equal(findLabel(items, { label: "Search" }).role, "button");
  assert.equal(findLabel(items, { label: "search field" }).role, "field");
});

test("a click that lands on the microphone moves to the Search button it named", () => {
  const r = aim(items, at(1420, 180, "Search"), bounds);
  assert.equal(r.item.target.control.id, header[1].id);
  assert.deepEqual(pixels(r), { x: 1342, y: 177 });
});

test("a click just below the search box goes into the box", () => {
  const r = aim(items, at(700, 205, "Search"), bounds);
  assert.equal(r.item.role, "field");
  assert.equal(pixels(r).y, 177);
});

test("a click inside a text field keeps its horizontal position", () => {
  const r = aim(items, at(700, 162), bounds);
  assert.equal(r.item.role, "field");
  assert.deepEqual(pixels(r), { x: 700, y: 177 });
});

test("a click on a button's edge moves to its center", () => {
  const r = aim(items, at(1577, 150), bounds);
  assert.equal(r.item.target.control.id, header[3].id);
  assert.deepEqual(pixels(r), { x: 1651, y: 177 });
});

test("names match whole words and ignore case and punctuation", () => {
  assert.equal(
    aim(items, at(1440, 160, "search with your VOICE!"), bounds).item.target
      .control.id,
    header[2].id,
  );
  assert.equal(
    aim(items, at(1640, 210, "Create button"), bounds).item.target.control.id,
    header[3].id,
  );
});

test("clicks are never moved by guesswork", () => {
  // Empty space with no name, or a name that matches nothing nearby.
  assert.equal(aim(items, at(300, 900), bounds), null);
  assert.equal(aim(items, at(300, 900, "Subscribe"), bounds), null);
  // A matching name far from the model's point is a different control.
  assert.equal(aim(items, at(1300, 1000, "Search"), bounds), null);
  // Two equally close controls with the same name stay ambiguous.
  assert.equal(aim(items, at(720, 630, "More actions"), bounds), null);
  // A close but unique match is taken.
  assert.equal(
    aim(items, at(670, 630, "More actions"), bounds).item.target.control.id,
    header[4].id,
  );
});

test("an exact name a little further away is found when it is clearly closest", () => {
  // Too far for a nearby match, but the only "Create" on screen.
  const create = aim(items, at(1250, 400, "Create"), bounds);
  assert.equal(create.item.target.control.id, header[3].id);
  assert.equal(create.named, true);
  assert.deepEqual(pixels(create), { x: 1651, y: 177 });
  // Of two far controls with the same name, the clearly closer one wins.
  assert.equal(
    aim(items, at(450, 900, "More actions"), bounds).item.target.control.id,
    header[4].id,
  );
  // Equally far apart stays ambiguous, and a partial name is not enough.
  assert.equal(aim(items, at(720, 900, "More actions"), bounds), null);
  assert.equal(aim(items, at(1250, 400, "Create something"), bounds), null);
});

test("the guard aims with the local snapshot and leaves other steps alone", async () => {
  const guard = new Guard({
    bounds: () => bounds,
    access: new Access(
      {
        snapshot: () => ({ window: "w", controls: header }),
        press: () => false,
        matches: () => true,
      },
      120,
    ),
    read: async () => "frame",
    patchMatches: () => true,
    approve: async () => true,
    showLabel: () => {},
    delay: async () => {},
  });
  const miss = at(1420, 180, "Search");
  // No screen observed yet: nothing to aim with.
  assert.equal(await guard.aim(miss), miss);
  await guard.observe("frame");
  assert.deepEqual(pixels(await guard.aim(miss)), { x: 1342, y: 177 });
  const type = { action: "type", text: "hi" };
  assert.equal(await guard.aim(type), type);
});

test("a click target is optional, cleaned and kept only for clicks", () => {
  const [click, type] = validate([
    { action: "click", x: 1, y: 2, target: "  Search‮\n " },
    { action: "type", text: "x", target: "Search" },
  ]);
  assert.equal(click.target, "Search");
  assert.equal("target" in type, false);
  const [bad] = validate([{ action: "click", x: 1, y: 2, target: 42 }]);
  assert.equal("target" in bad, false);
});

// A guard whose first look at the screen no longer matches what the model saw.
function moved({ matches = () => true } = {}) {
  let looks = 0;
  const guard = new Guard({
    bounds: () => bounds,
    access: new Access(
      {
        snapshot: () => ({ window: "w", controls: header }),
        press: () => false,
        matches,
      },
      120,
    ),
    read: async () => "frame-" + ++looks,
    // Only the very first comparison sees a change.
    patchMatches: (a) => a !== "model-frame",
    approve: async () => true,
    showLabel: () => {},
    delay: async () => {},
    reviewMode: () => "matters",
  });
  return guard;
}

test("when the page moved, the guard looks again and finds the named control", async () => {
  const guard = moved();
  await guard.observe("model-frame");
  const step = at(1420, 180, "Search");
  const result = await guard.before(step, async () => {}, { usePointer: true });
  assert.equal(result.target.control.id, header[1].id);
  assert.deepEqual(pixels(result.step), { x: 1342, y: 177 });
  assert.notEqual(result.frame, "model-frame");
});

test("without a name, or after the person approved, a change still stops the click", async () => {
  const { Changed } = require("../app/controls/guard");
  const guard = moved();
  await guard.observe("model-frame");
  await assert.rejects(
    guard.before({ ...at(300, 900), effect: "none" }, async () => {}, {
      usePointer: true,
    }),
    (e) => e instanceof Changed && e.changed === true,
  );
  const asked = moved();
  await asked.observe("model-frame");
  await assert.rejects(
    asked.before(at(1420, 180, "Search"), async () => {}, {
      usePointer: true,
      requireReview: true,
    }),
    (e) => e.changed === true,
  );
});

test("a failed accessibility check falls back to the picture at the click", async () => {
  const guard = moved({ matches: () => false });
  const target = { window: "w", control: header[1] };
  // The picture still matches: click.
  await guard.recheck({ target, frame: "frame-a" }, at(1342, 177), {
    x: 1342,
    y: 177,
  });
  // The picture changed too: stop.
  await assert.rejects(
    guard.recheck({ target, frame: "model-frame" }, at(1342, 177), {
      x: 1342,
      y: 177,
    }),
    (e) => e.changed === true,
  );
});

// Google Vids: the toolbar was all Potato could read in time, and the cards
// stand in a popup drawn by the page.
const card = control(
  7,
  "button",
  "Edit videos New Transform your videos with Omni",
  684,
  417,
  176,
  216,
);
const tool = control(8, "button", "Tool 112", 740, 500, 60, 60);
function cards({ near = () => null, readText } = {}) {
  const calls = [];
  const guard = new Guard({
    bounds: () => bounds,
    access: new Access(
      {
        snapshot: () => ({ window: "w", controls: header }),
        near: (options) => {
          calls.push(options);
          return near(options);
        },
        matches: () => true,
      },
      200,
    ),
    read: async () => "frame",
    readText,
    patchMatches: () => false,
    reviewMode: () => "never",
    activeWindow: () => "w",
    delay: async () => {},
  });
  return { guard, calls };
}
test("a card in a popup is found around the model's point", async () => {
  const { guard, calls } = cards({
    near: () => ({ window: "w", controls: [tool, card] }),
  });
  await guard.observe("frame");
  for (const target of ["Edit videos", "Edit video", "Edit videos button"]) {
    const step = await guard.aim(at(870, 640, target));
    assert.deepEqual(pixels(step), { x: 772, y: 525 }, target);
    // The button behind the popup doesn't make the place ambiguous.
    const before = await guard.before(step, async () => {}, {
      usePointer: true,
    });
    assert.equal(before.target.control.id, card.id);
  }
  assert.deepEqual(calls[0].point, { x: 870, y: 640 });
  assert.equal(calls[0].reach, 384);
});
test("a named control nearby needs no second look", async () => {
  const { guard, calls } = cards();
  await guard.observe("frame");
  await guard.aim(at(1340, 175, "Search"));
  assert.equal(calls.length, 0);
});
test("words read in the picture place a click only where nothing has a name", async () => {
  const spot = { x: 400, y: 450 };
  const { guard } = cards({ readText: async () => spot });
  await guard.observe("frame");
  const step = await guard.aim(at(780, 600, "Edit videos"));
  // An unnamed match under the point is kept as it was.
  assert.deepEqual(pixels(step), { x: 780, y: 600 });
  const free = await guard.aim(at(800, 520, "Edit videos"));
  assert.deepEqual([free.x, free.y], [400, 450]);
  // A moving thumbnail beside words that were just read is no change.
  await guard.before(free, async () => {}, { usePointer: true });
  await assert.rejects(
    guard.before(at(1000, 900, "Other"), async () => {}, { usePointer: true }),
    /target changed/,
  );
});
test("a failing text reader leaves the model's own point", async () => {
  const { guard } = cards({
    readText: async () => {
      throw Error("no picture");
    },
  });
  await guard.observe("frame");
  const step = at(800, 520, "Edit videos");
  assert.deepEqual(await guard.aim(step), step);
});
test("the whole name wins over a menu that is only a part of it", () => {
  const list = controlMap(
    {
      window: "w",
      controls: [
        control(1, "menuitem", "Edit", 700, 380, 40, 30),
        { ...card, id: "2".repeat(64) },
      ],
    },
    bounds,
  );
  assert.match(
    aim(list, at(720, 412, "Edit videos"), bounds).item.name,
    /^Edit videos/,
  );
});
test("card titles side by side are read one by one", () => {
  const { nearWords } = require("../app/visual-target");
  const word = (text, left, top, end = false, confidence = 0.96) => ({
    text,
    confidence,
    flags: end ? 2 : 0,
    rect: { left, right: left + text.length * 8, top, bottom: top + 16 },
  });
  const row = [
    word("Create", 0, 0),
    word("videos", 54, 0),
    word("Edit", 200, 0),
    word("videos", 238, 0),
    word("New", 292, 0),
    word("Personal", 400, 0),
    word("avatar", 470, 0, true),
  ];
  const point = nearWords(row, "Edit video", { x: 250, y: 40 });
  assert.equal(point.x, 243);
  assert.ok(nearWords(row, "Personal avatar card", { x: 430, y: 0 }));
  // A sentence is no button, and two equal labels are not guessed between.
  const line = "you can edit videos here now".split(" ");
  let x = 0;
  const sentence = line.map((t, i) => {
    const w = word(t, x, 0, i === line.length - 1);
    x += t.length * 8 + 6;
    return w;
  });
  assert.equal(nearWords(sentence, "Edit videos", { x: 0, y: 0 }), null);
  const twice = [word("Share", 0, 0, true), word("Share", 90, 0, true)];
  assert.equal(nearWords(twice, "Share", { x: 65, y: 8 }), null);
});
