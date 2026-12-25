const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Recorder } = require("../app/recorder");
const { local, validate } = require("../app/commands");
const { cost } = require("../app/controls/cost");
const windows = { skip: process.platform !== "win32" };

function setup(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "potato-recorder-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ipc = new EventEmitter();
  const calls = {};
  ipc.handle = (name, fn) => (calls[name] = fn);
  const finished = [];
  let win,
    awake = 0;
  const recorder = new Recorder({
    ipc,
    folder: () => dir,
    open: () => {
      win = new EventEmitter();
      win.sent = [];
      win.webContents = { mainFrame: {}, send: (name) => win.sent.push(name) };
      win.isDestroyed = () => !!win.gone;
      win.destroy = () => (win.gone = true);
      return win;
    },
    finished: (result) => finished.push(result),
    awake: () => {
      awake++;
      return () => awake--;
    },
    ...options,
  });
  const page = (name, ...args) =>
    calls["recorder:" + name]({ sender: win.webContents }, ...args);
  return {
    recorder,
    page,
    finished,
    dir,
    window: () => win,
    awake: () => awake,
    done: (problem = "") =>
      ipc.emit("recorder:done", { sender: win.webContents }, problem),
    stranger: (name, ...args) =>
      calls["recorder:" + name]({ sender: {} }, ...args),
  };
}

test("a recording goes on until it is stopped, then keeps every piece", async (t) => {
  const r = setup(t);
  const started = r.recorder.start({ microphone: "mic" });
  assert.deepEqual(await r.page("ready"), {
    seconds: undefined,
    microphone: "mic",
  });
  assert.ok(r.recorder.owns(r.window().webContents.mainFrame));
  assert.equal(r.recorder.owns({}), false);
  await r.page("started", "video/mp4;codecs=avc1");
  await started;
  assert.equal(r.awake(), 1, "the display stays on");
  await assert.rejects(r.recorder.start(), /already being recorded/);
  for (const piece of ["one ", "two ", "three"])
    await r.page("chunk", Buffer.from(piece));
  await r.stranger("chunk", Buffer.from("nobody"));
  const stopping = r.recorder.stop();
  assert.deepEqual(r.window().sent, ["recorder:stop"]);
  // The last piece arrives after Stop.
  await r.page("chunk", Buffer.from(" last"));
  r.done();
  const { file, problem } = await stopping;
  assert.equal(problem, "");
  assert.match(path.basename(file), /^Potato recording [\d-]+ [\d.]+\.mp4$/);
  assert.equal(fs.readFileSync(file, "utf8"), "one two three last");
  assert.equal(r.recorder.active, false);
  assert.equal(r.awake(), 0);
  assert.equal(r.finished.length, 1);
  await assert.rejects(r.recorder.stop(), /Nothing is being recorded/);
});

test("a recording that cannot start leaves no empty file", async (t) => {
  const r = setup(t);
  const started = r.recorder.start();
  r.done("The screen could not be recorded");
  await assert.rejects(started, /could not be recorded/);
  assert.deepEqual(fs.readdirSync(r.dir), []);
  assert.equal(r.recorder.active, false);
});

test("a nearly full disk stops the recording and keeps the video", async (t) => {
  const r = setup(t, { free: async () => 1000 });
  const started = r.recorder.start();
  await r.page("started", "video/mp4");
  await started;
  await r.page("chunk", Buffer.from("video"));
  assert.deepEqual(r.window().sent, ["recorder:stop"]);
  r.done();
  const { file, note } = await r.recorder.stop().catch(() => r.finished[0]);
  assert.match(note || r.finished[0].note, /disk is almost full/);
  assert.equal(fs.readFileSync(file || r.finished[0].file, "utf8"), "video");
});

test("spoken recording commands need no length", windows, () => {
  for (const text of [
    "start recording",
    "record my screen",
    "Record the screen with audio.",
    "start screen recording",
    "recording shuru karo",
  ])
    assert.deepEqual(validate([local(text)]), [{ action: "record" }], text);
  for (const text of ["stop recording", "stop the screen recording"])
    assert.deepEqual(local(text), { action: "stop_recording" }, text);
  assert.deepEqual(validate([local("record 90 seconds")]), [
    { action: "record", seconds: 90 },
  ]);
  assert.equal(local("record a song in audacity"), undefined);
});

test("dragging asks first, except where it can be undone", windows, () => {
  const drag = { action: "drag", x: 10, y: 20, to_x: 300, to_y: 20 };
  validate([{ ...drag }]);
  const on = (id) => cost(drag, { app: { id }, platform: "win32" });
  for (const id of ["CapCut.exe", "Adobe Premiere Pro.exe", "Photoshop.exe"])
    assert.equal(on(id), null, id);
  for (const id of ["explorer.exe", "chrome.exe", ""])
    assert.equal(on(id), "move", id);
  assert.equal(
    cost({ ...drag, effect: "delete" }, { app: { id: "CapCut.exe" } }),
    "delete",
  );
});

test("a snap of one thing needs its whole box", () => {
  const snap = { action: "save_screenshot", x: 100, y: 100, w: 300, h: 200 };
  validate([{ ...snap }]);
  assert.throws(() => validate([{ ...snap, h: undefined }]), /Invalid region/);
});
