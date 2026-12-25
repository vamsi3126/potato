const test = require("node:test");
const assert = require("node:assert/strict");
const plan = require("../app/clip-plan");

const looks = (length, best) =>
  Array.from({ length: 8 }, (_, i) => {
    const at = ((i + 0.5) * length) / 8;
    return {
      at,
      sharp: Math.abs(at - best) < length / 8 ? 10 : 2,
      light: 0.5,
      motion: 0.08,
    };
  });
const clip = (n, length, best = length / 2) => ({
  n,
  length,
  width: 1920,
  height: 1080,
  looks: looks(length, best),
});
const photo = (n) => ({ n, photo: true, width: 1000, height: 1500, looks: [] });

test("the beat of a click track is found, and noise has none", () => {
  const rate = 11025;
  for (const bpm of [90, 120, 128]) {
    const samples = new Float32Array(rate * 20);
    for (let t = 0.2; t < 20; t += 60 / bpm)
      for (let i = 0; i < 500; i++)
        samples[Math.floor(t * rate) + i] =
          Math.sin(i * 0.4) * Math.exp(-i / 120);
    const found = plan.beats(samples, rate);
    assert.ok(Math.abs(found.bpm - bpm) <= 1.5, bpm + " was " + found.bpm);
    assert.ok(Math.abs(found.first - 0.2) < 0.04, "first " + found.first);
  }
  const held = new Float32Array(rate * 20).map((_, i) => Math.sin(i * 0.1));
  assert.equal(plan.beats(held, rate), null);
  assert.equal(plan.beats(new Float32Array(rate), rate), null);
});

function cutList(clips, options) {
  let start = 0;
  const cuts = plan.compose(clips, options).map((c) => {
    const cut = { ...c, start };
    start += c.to - c.from;
    return cut;
  });
  return { cuts, length: start };
}
test("an automatic cut takes the best parts, on the beat, without repeats", () => {
  const clips = [clip(1, 20, 15), clip(2, 12, 3), photo(3), clip(4, 30, 22)];
  const made = cutList(clips, { length: 30, beat: 0.5 });
  assert.ok(Math.abs(made.length - 30) <= 1.5, "length " + made.length);
  assert.deepEqual([...new Set(made.cuts.map((c) => c.n))], [1, 2, 3, 4]);
  const [first] = made.cuts;
  assert.ok(first.from < 15 && first.to > 15, "starts with the best of clip 1");
  for (const cut of made.cuts) {
    const beats = cut.start / 0.5;
    assert.ok(
      Math.abs(beats - Math.round(beats)) < 0.01,
      "cut at " + cut.start,
    );
    const source = clips.find((c) => c.n === cut.n);
    if (!source.photo) assert.ok(cut.from >= 0 && cut.to <= source.length);
  }
  for (const n of [1, 2, 4]) {
    const parts = made.cuts
      .filter((c) => c.n === n)
      .sort((a, b) => a.from - b.from);
    for (let i = 1; i < parts.length; i++)
      assert.ok(parts[i].from >= parts[i - 1].to - 0.06, "repeated " + n);
  }
});

test("little material gives a short video instead of repeats", () => {
  const made = cutList([clip(1, 5)], { length: 60 });
  assert.ok(made.length <= 5.01);
});

test("clips are found by folder name, and only chosen files are served", async (t) => {
  const fs = require("node:fs");
  const path = require("node:path");
  const { EventEmitter } = require("node:events");
  const { Clips } = require("../app/clips");
  const home = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "clips-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const put = (...name) => {
    const file = path.join(home, ...name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "0123456789");
  };
  put("videos", "Goa Trip", "a.mp4");
  put("videos", "Goa Trip", "notes.txt");
  put("downloads", "Same", "x.mp4");
  put("pictures", "Same", "y.jpg");
  put("music", "Album", "song.mp3");
  const ipc = new EventEmitter();
  const calls = {};
  ipc.handle = (name, fn) => (calls[name] = fn);
  let win;
  const clips = new Clips({
    ipc,
    folder: (name) => path.join(home, name),
    open: () =>
      (win = { webContents: {}, isDestroyed: () => false, destroy() {} }),
  });
  await assert.rejects(clips.look("same"), /More than one folder/);
  await assert.rejects(clips.look("nowhere"), /no folder called/);
  await assert.rejects(clips.look("../secret"), /not a path/);
  await assert.rejects(clips.look("C:/Users"), /not a path/);
  const looking = clips.look("goa trip");
  while (!win) await new Promise(setImmediate);
  const event = { sender: win.webContents };
  assert.equal(calls["clips:job"]({ sender: {} }), null);
  const job = calls["clips:job"](event);
  assert.deepEqual(job.clips, [{ n: 1, photo: false }]);
  assert.equal(job.songs.length, 1);
  const get = (address, range) =>
    clips.respond(new Request(address, { headers: range ? { range } : {} }));
  const part = get(`clip://file/${job.token}/1`, "bytes=2-4");
  assert.equal(part.status, 206);
  assert.equal(await part.text(), "234");
  assert.equal(get(`clip://file/${job.token}/2`).status, 404);
  assert.equal(get("clip://file/other/1").status, 404);
  ipc.emit("clips:done", event, {
    clips: [{ ...clip(1, 30), photo: false, color: [0.1, 0.15, 0.3] }],
    songs: [{ n: 101, length: 60, bpm: 120, beat: 0.5 }],
    broken: [],
  });
  const text = await looking;
  assert.match(text, /1 · "a\.mp4" · 0:30 .*dark and cool/);
  assert.match(text, /120 bpm/);
  assert.equal(get(`clip://file/${job.token}/1`).status, 404, "closed after");
});
