const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { VoiceId, lines, readWave, speechOnly } = require("../app/voice-id");
const { OwnerGate } = require("../app/owner-gate");
const { wave } = require("../app/speech");

const vault = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(text).map((b) => b ^ 0x5a),
  decryptString: (data) => Buffer.from(data.map((b) => b ^ 0x5a)).toString(),
};
// A “voice” here is its loudness: 8000 is the owner, 3000 is somebody else.
const embed = async (samples) =>
  Math.max(...samples) * 32768 > 5000 ? [1, 0.1] : [0.1, 1];
const speech = (level, seconds, rate = 16000) =>
  Int16Array.from({ length: rate * seconds }, (_, i) =>
    i % 2 ? level : -level,
  );
function voice(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "potato-voice-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "voice.enc");
  const make = () => new VoiceId({ file, vault, embed, ...options });
  return { file, make, id: make() };
}
async function enrol(id) {
  id.begin();
  for (const _ of lines)
    assert.equal(await id.learn(speech(8000, 2), 16000), undefined);
}
const clip = (level, seconds) =>
  wave(Buffer.from(speech(level, seconds).buffer), 16000).split(",")[1];

test("nothing changes until a voice has been learned", async (t) => {
  const { id } = voice(t);
  assert.equal(id.on, false);
  assert.equal(id.state().offer, true);
  assert.equal(await id.hears("", 0), true);
});
test("after the lines are read only that voice matches, also after a restart", async (t) => {
  const { id, make, file } = voice(t);
  await enrol(id);
  assert.ok(!fs.readFileSync(file).toString().includes("prints"));
  for (const known of [id, make()]) {
    assert.equal(known.on, true);
    assert.equal(known.state().offer, false);
    assert.equal(await known.hears(clip(8000, 1)), true);
    assert.equal(await known.hears(clip(3000, 1)), false);
  }
});
test("the voice is saved where Windows refuses to rename", async (t) => {
  const { id, make, file } = voice(t);
  t.mock.method(fs, "renameSync", () => {
    throw Object.assign(Error("cross-device link"), { code: "EXDEV" });
  });
  await enrol(id);
  assert.equal(make().on, true);
  assert.equal(fs.existsSync(file + ".new"), false);
});
test("a short or different reading is asked for again", async (t) => {
  const { id } = voice(t);
  id.begin();
  assert.match(await id.learn(speech(8000, 0.4), 16000), /too short/);
  assert.equal(await id.learn(speech(8000, 2), 16000), undefined);
  assert.match(await id.learn(speech(3000, 2), 16000), /different/);
  assert.equal(id.enrolled, false);
});
test("a check that can't be done counts as somebody else", async (t) => {
  const { id, make, file } = voice(t);
  await enrol(id);
  assert.equal(await id.hears(undefined), false);
  assert.equal(await id.hears("bm90IGEgd2F2ZQ=="), false);
  id.embed = async () => {
    throw Error("engine");
  };
  assert.equal(await id.hears(clip(8000, 1)), false);
  fs.writeFileSync(file, "damaged");
  const damaged = make();
  assert.equal(damaged.on, true);
  assert.equal(damaged.state().broken, true);
  assert.equal(await damaged.hears(clip(8000, 1)), false);
  damaged.set(false);
  assert.equal(damaged.on, false);
});
test("Not now is remembered, and turning it off keeps the voiceprint", async (t) => {
  const { id, make } = voice(t);
  id.skip();
  assert.equal(make().state().offer, false);
  await enrol(id);
  id.set(false);
  assert.equal(make().on, false);
  assert.equal(make().enrolled, true);
  id.forget();
  assert.equal(make().enrolled, false);
});
test("the voiceprint is never written without encryption", async (t) => {
  const { id, file } = voice(t, {
    vault: { ...vault, isEncryptionAvailable: () => false },
  });
  await assert.rejects(enrol(id), /encrypt/);
  assert.equal(fs.existsSync(file), false);
  assert.equal(id.on, false);
});
test("only the owner's Hey Potato is added to the voiceprint", async (t) => {
  const { id } = voice(t);
  await enrol(id);
  assert.equal(await id.confirm(clip(3000, 1)), false);
  assert.equal(id.saved.prints.length, lines.length);
  assert.equal(await id.confirm(clip(8000, 1)), true);
  assert.equal(id.saved.prints.length, lines.length + 1);
});
test("reads Windows wave files and drops silence", () => {
  const heard = readWave(clip(8000, 1));
  assert.equal(heard.rate, 16000);
  assert.equal(heard.pcm.length, 16000);
  const quiet = new Int16Array(48000);
  quiet.set(speech(8000, 1), 16000);
  assert.equal(speechOnly(quiet, 16000).seconds, 1);
  assert.equal(speechOnly(new Int16Array(16000), 16000).seconds, 0);
});

// Play levels, in blocks of 20 ms, and collect what reaches the AI.
async function play(script, matches) {
  const out = [];
  let ignored = 0;
  const gate = new OwnerGate({
    rate: 16000,
    matches: matches || (async (pcm) => pcm.findLast((x) => x > 0) === 8000),
    send: (data) => out.push(data.readInt16LE(2)),
    ignored: () => ignored++,
  });
  for (const [level, blocks] of script)
    for (let i = 0; i < blocks; i++) {
      gate.push(Buffer.from(speech(level, 0.02).buffer));
      await new Promise(setImmediate);
    }
  const count = (level) => out.filter((x) => x === level).length;
  return { gate, out, count, ignored };
}
test("the owner's words reach the AI whole, and no one else's do", async () => {
  const mine = await play([
    [0, 20],
    [8000, 90],
    [0, 60],
  ]);
  assert.equal(mine.count(8000), 90);
  assert.equal(mine.ignored, 0);
  const other = await play([
    [0, 20],
    [3000, 200],
    [0, 60],
  ]);
  assert.equal(other.count(3000), 0);
  assert.equal(other.ignored, 1);
  assert.ok(other.count(0) >= 100, "the AI hears silence instead");
});
test("a short command is checked when it ends; a click is dropped", async () => {
  assert.equal(
    (
      await play([
        [0, 20],
        [8000, 25],
        [0, 40],
      ])
    ).count(8000),
    25,
  );
  assert.equal(
    (
      await play([
        [0, 20],
        [3000, 25],
        [0, 40],
      ])
    ).count(3000),
    0,
  );
  const click = await play([
    [0, 20],
    [8000, 6],
    [0, 40],
  ]);
  assert.equal(click.count(8000), 0);
  assert.equal(click.ignored, 0);
});
test("faint speech below the threshold becomes real silence", async () => {
  const { out } = await play([[200, 80]]);
  assert.ok(out.every((x) => x === 0));
});
test("a quiet voice in a quiet room is checked, then made clear", async () => {
  const quiet = (level) => async (pcm) => pcm.findLast((x) => x > 0) === level;
  const script = [
    [0, 20],
    [300, 60],
    [0, 60],
  ];
  const mine = await play(script, quiet(300));
  assert.equal(mine.count(1200), 60);
  assert.equal(mine.ignored, 0);
  const other = await play(script, quiet(1));
  assert.ok(other.out.every((x) => x === 0));
  assert.equal(other.ignored, 1);
});
test("a steady noise becomes the sound of the room", async () => {
  const { out, ignored } = await play(
    [
      [0, 20],
      [250, 1500],
    ],
    async () => false,
  );
  assert.ok(out.every((x) => x === 0));
  assert.ok(ignored <= 2, String(ignored));
  const { count } = await play([
    [250, 600],
    [8000, 60],
    [250, 60],
  ]);
  assert.ok(count(8000) >= 60);
});
test("a very short word is checked and never lost without a word", async () => {
  const word = [
    [0, 20],
    [8000, 8],
    [0, 40],
  ];
  assert.equal((await play(word)).count(8000), 8);
  const other = await play(word, async () => false);
  assert.equal(other.count(8000), 0);
  assert.equal(other.ignored, 1);
});
test("another voice right after the owner is cut off", async () => {
  const { count } = await play([
    [0, 20],
    [8000, 90],
    [0, 10],
    [3000, 400],
    [0, 40],
  ]);
  assert.equal(count(8000), 90);
  assert.ok(count(3000) <= 100, String(count(3000)));
  const later = await play([
    [0, 20],
    [8000, 90],
    [0, 40],
    [3000, 400],
    [0, 40],
  ]);
  assert.equal(later.count(3000), 0);
});
test("the owner is heard over a voice that never pauses", async () => {
  const { count } = await play([
    [3000, 400],
    [8000, 200],
  ]);
  assert.ok(count(8000) > 80, String(count(8000)));
});
test("a failed check and a closed gate let nothing through", async () => {
  const failed = await play(
    [
      [0, 20],
      [8000, 90],
      [0, 40],
    ],
    async () => {
      throw Error("engine");
    },
  );
  assert.equal(failed.count(8000), 0);
  let release;
  const out = [];
  const gate = new OwnerGate({
    rate: 16000,
    matches: () => new Promise((resolve) => (release = resolve)),
    send: (data) => out.push(data.readInt16LE(2)),
  });
  for (let i = 0; i < 70; i++)
    gate.push(Buffer.from(speech(8000, 0.02).buffer));
  gate.close();
  release(true);
  await new Promise(setImmediate);
  assert.ok(!out.includes(8000));
});
