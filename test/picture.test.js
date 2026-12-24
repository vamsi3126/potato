const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createPicture, pictureName, models } = require("../app/picture");
const { validate } = require("../app/commands");
const { TaskFiles } = require("../app/task-files");
const { Attempts } = require("../app/evidence");
const { desktopRequest } = require("../app/desktop-voice");
const { launchRequest } = require("../app/commands");
const { local } = require("../app/commands");

const png = Buffer.from("89504e470d0a1a0a00", "hex");
const answer = (parts, status = 200) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts } }] }), {
    status,
  });
const image = (extra = {}) => ({
  inlineData: { mimeType: "image/png", data: png.toString("base64") },
  ...extra,
});

test("a picture is asked for once, with the key only in a header", async () => {
  const sent = [];
  const made = await createPicture(
    { prompt: "a red cat on a bike", key: "test-key" },
    async (url, init) => {
      sent.push({ url, init });
      return answer([{ text: "Here you go" }, image()]);
    },
  );
  assert.equal(sent.length, 1);
  assert.ok(sent[0].url.endsWith("/" + models[0] + ":generateContent"));
  assert.ok(!sent[0].url.includes("test-key"));
  assert.ok(!sent[0].init.body.includes("test-key"));
  assert.match(sent[0].init.body, /a red cat on a bike/);
  assert.equal(made.type, "png");
  assert.deepEqual(made.bytes, png);
});

test("changing a picture sends that picture along", async () => {
  let body;
  await createPicture(
    {
      prompt: "make it blue",
      key: "k",
      source: { bytes: png, type: "image/png" },
    },
    async (url, init) => {
      body = JSON.parse(init.body);
      return answer([image({ thought: true }), image()]);
    },
  );
  const [first, second] = body.contents[0].parts;
  assert.equal(first.inlineData.data, png.toString("base64"));
  assert.equal(second.text, "make it blue");
});

test("another model is tried only when the key doesn't have the first", async () => {
  let calls = 0;
  await createPicture({ prompt: "a hill", key: "k" }, async () =>
    ++calls === 1 ? answer([], 404) : answer([image()]),
  );
  assert.equal(calls, 2);
  for (const status of [403, 429]) {
    calls = 0;
    await assert.rejects(
      createPicture({ prompt: "a hill", key: "k" }, async () => {
        calls++;
        return answer([], status);
      }),
      /Nothing was made\. Make it on the website.*open gemini/,
    );
    assert.equal(calls, 1);
  }
  await assert.rejects(createPicture({ prompt: "x", key: "" }), /open gemini/);
});

test("a refusal is reported and never passed off as a picture", async () => {
  await assert.rejects(
    createPicture({ prompt: "x", key: "k" }, async () =>
      answer([{ text: "I can't make that one." }]),
    ),
    /made no picture\. It said: I can't make that one/,
  );
  await assert.rejects(
    createPicture({ prompt: "x", key: "k" }, async () => answer([], 500)),
    /error 500/,
  );
});

test("the picture is saved under its own name and never replaces another", async () => {
  assert.equal(pictureName("A red cat on a bike!"), "a-red-cat-on-a-bike");
  assert.equal(pictureName("../../.."), "picture");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "potato-picture-"));
  try {
    const files = new TaskFiles(() => dir);
    const signal = new AbortController().signal;
    const one = await files.keep(png, "cat", "png", signal);
    const two = await files.keep(png, "cat", "png", signal);
    assert.notEqual(one, two);
    assert.equal(path.dirname(one), path.join(dir, "Potato"));
    assert.deepEqual(await fs.readFile(one), png);
    // "Attach it to the email" takes the picture that was just made.
    assert.equal(files.current.file, two);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("create_image stands alone and the same one isn't paid for twice", () => {
  const step = () => ({
    action: "create_image",
    text: "a hill",
    effect: "none",
  });
  assert.equal(validate([step()])[0].edit, false);
  assert.throws(() => validate([step(), step()]), /alone/);
  assert.throws(() => validate([{ ...step(), text: "" }]), /Invalid text/);
  const attempts = new Attempts();
  attempts.claim(step());
  assert.throws(() => attempts.claim(step()));
  assert.ok(!attempts.unknown);
  // A failed one may be asked for again.
  attempts.release();
  attempts.claim(step());
});

test("asking for a picture goes to the AI, not to a click or an app", () => {
  for (const text of [
    "draw a red cat on a bike",
    "draw me an image of a village at sunset",
    "create an image of a potato king",
    "generate a logo for my shop",
    "make a picture of a rainy street",
    "can you draw a lion",
    "ek sher ki photo banao",
  ]) {
    assert.ok(!desktopRequest(text), text);
    assert.ok(!local(text, "en"), text);
    assert.ok(!launchRequest(text, "en"), text);
  }
});
