const test = require("node:test");
const assert = require("node:assert/strict");
const { Files, fileAction, blindDelete, pick } = require("../app/files");
const { validate } = require("../app/commands");

const items = [
  { name: "Sample-pro", folder: true },
  { name: "torrent", folder: true },
  { name: "torrent.zip", folder: false },
  { name: "Resume 2026.pdf", folder: false },
];
const setup = (over = {}) => {
  const sent = [];
  const ask = async (request) => {
    sent.push(request);
    if (request.op === "list")
      return {
        path: "D:\\Projects\\SamplePro",
        items,
        selected: ["Sample-pro"],
        ...over.view,
      };
    return over.done || { ok: true, to: "D:\\Projects\\SamplePro\\Sample-pro" };
  };
  return { sent, run: (step) => fileAction({ action: "files", ...step }, ask) };
};
const name = (said) => pick(items, said).item?.name;

test("an item is found by its own name, never by one that looks alike", () => {
  for (const said of [
    "Sample-pro",
    "sample pro",
    "SamplePro",
    "sample-pro folder",
  ])
    assert.equal(name(said), "Sample-pro", said);
  assert.equal(name("torrent folder"), "torrent");
  assert.equal(name("torrent zip file"), "torrent.zip");
  assert.equal(name("torrent.zip"), "torrent.zip");
  assert.equal(name("resume 2026"), "Resume 2026.pdf");
  // Two things fit, or nothing does.
  assert.equal(pick(items, "torrent").choices.length, 2);
  for (const said of ["sample", "projects", "...", ""])
    assert.deepEqual(pick(items, said), { choices: [] }, said);
});

test("deleting takes the named item, not the highlighted one", async () => {
  const { sent, run } = setup();
  assert.match(
    await run({ op: "delete", text: "torrent folder" }),
    /^Moved to the Recycle Bin .*"torrent"\. Checked/,
  );
  assert.deepEqual(sent[1], {
    op: "delete",
    path: "D:\\Projects\\SamplePro",
    names: ["torrent"],
  });
});

test("nothing is done when the name is unclear or missing", async () => {
  for (const [step, message] of [
    [{ op: "delete", text: "torrent" }, /could be any of these.*torrent\.zip/],
    [
      { op: "delete", text: "videos" },
      /There is no "videos".*Nothing was done/,
    ],
    [{ op: "delete", text: "torrent folder\nvideos" }, /There is no "videos"/],
    [{ op: "rename", text: "torrent.zip", to: "a/b" }, /can't be a name/],
    [{ op: "move", text: "torrent.zip", to: "somewhere" }, /Where to/],
    [{ op: "new_folder", text: "..\\x" }, /can't be a folder name/],
  ]) {
    const { sent, run } = setup();
    await assert.rejects(run(step), message);
    assert.deepEqual(
      sent.map((s) => s.op),
      ["list"],
    );
  }
});

test("a file keeps its ending, and programs aren't started this way", async () => {
  const { sent, run } = setup();
  await run({ op: "rename", text: "resume 2026", to: "CV" });
  assert.equal(sent[1].to, "CV.pdf");
  await run({ op: "move", text: "torrent.zip", to: "sample pro" });
  assert.equal(sent[3].to, "Sample-pro");
  await run({ op: "copy", text: "torrent.zip", to: "my downloads folder" });
  assert.equal(sent[5].known, "downloads");
  const program = setup({
    view: { items: [{ name: "setup.exe", folder: false }] },
  });
  await assert.rejects(program.run({ op: "open", text: "setup" }), /program/);
});

test("what didn't happen is never reported as done", async () => {
  const failed = setup({ done: { ok: false, left: ["torrent"] } });
  await assert.rejects(
    failed.run({ op: "delete", text: "torrent folder" }),
    /couldn't finish.*Still there: "torrent"/,
  );
  const moved = setup({ done: { error: "moved" } });
  await assert.rejects(
    moved.run({ op: "delete", text: "torrent folder" }),
    /folder in front changed\. Nothing was done/,
  );
  const elsewhere = setup({ view: { error: "front" } });
  await assert.rejects(
    elsewhere.run({ op: "list" }),
    /No File Explorer window/,
  );
});

test("the Delete key and button are refused in File Explorer only", () => {
  const files = { id: "explorer.exe" };
  for (const step of [
    { action: "press", text: "delete" },
    { action: "press", text: "shift+delete" },
    { action: "press", text: "ctrl+d" },
    { action: "click", target: "Delete" },
  ]) {
    assert.ok(blindDelete(step, files), JSON.stringify(step));
    assert.ok(!blindDelete(step, { id: "notepad.exe" }));
  }
  assert.ok(!blindDelete({ action: "press", text: "enter" }, files));
  assert.ok(!blindDelete({ action: "click", target: "New" }, files));
});

test("the files action is checked before it runs", () => {
  const step = { action: "files", op: "delete", text: "a", effect: "none" };
  assert.equal(validate([{ ...step }])[0].effect, "delete");
  assert.throws(() => validate([{ ...step }, { ...step }]), /alone/);
  assert.throws(() => validate([{ ...step, op: "wipe" }]), /give op/);
  assert.throws(() => validate([{ ...step, text: "" }]), /Name the file/);
  assert.throws(() => validate([{ ...step, op: "move" }]), /Say in to/);
});

test(
  "the Windows helper compiles and answers",
  { skip: process.platform !== "win32" },
  async () => {
    const files = new Files();
    try {
      // Reads whichever window is in front and changes nothing.
      const view = await files.ask({ op: "list" });
      assert.ok(
        view?.path || ["front", "virtual"].includes(view?.error),
        JSON.stringify(view)?.slice(0, 200),
      );
    } finally {
      files.stop();
    }
  },
);
