const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const { Gemini } = require("../app/gemini");
const { defaults } = require("../app/providers");

const jpeg = "data:image/jpeg;base64,";
const isFrame = (json) => !!JSON.parse(json).realtimeInput?.video;

// Sends in order, as fast as the uplink allows.
class SlowSocket extends EventEmitter {
  static rate = 100 * 1024;
  readyState = 1;
  sent = [];
  bufferedAmount = 0;
  most = 0;
  constructor() {
    super();
    let last = performance.now();
    this.drain = setInterval(() => {
      const now = performance.now();
      const gone = ((now - last) / 1000) * SlowSocket.rate;
      last = now;
      if (!this.stuck)
        this.bufferedAmount = Math.max(0, this.bufferedAmount - gone);
    }, 5);
    setImmediate(() => this.emit("open"));
  }
  send(json) {
    this.sent.push(json);
    if (JSON.parse(json).setup)
      return setImmediate(() =>
        this.emit("message", Buffer.from('{"setupComplete":{}}')),
      );
    this.bufferedAmount += json.length;
    this.most = Math.max(this.most, this.bufferedAmount);
  }
  close() {
    clearInterval(this.drain);
    this.readyState = 3;
    this.emit("close", 1000);
  }
}
async function start(t, size) {
  const errors = [];
  let n = 0;
  // Every look at the screen is different, like a video.
  const frame = async () => jpeg + String(++n).padStart(8, "0").repeat(size);
  const bot = new Gemini(
    "google-test",
    {
      provider: "gemini",
      model: defaults.gemini,
      preferences: "",
      frame,
      arm() {},
      cancel() {},
      status() {},
      done() {},
      error: (message) => errors.push(message),
    },
    SlowSocket,
  );
  t.after(() => bot.close());
  await bot.connect();
  return { bot, errors, looks: () => n };
}
const block = (bot) => Buffer.alloc(bot.rate / 25);

test("a changing screen on a slow uplink doesn't stall the voice", async (t) => {
  const { bot, errors } = await start(t, 50000);
  const { ws } = bot;
  const until = performance.now() + 4200;
  let blocks = 0;
  while (performance.now() < until && !errors.length) {
    bot.audio(block(bot));
    blocks++;
    await delay(20);
  }
  assert.deepEqual(errors, []);
  assert.ok(ws.most < 700 * 1024, String(ws.most));
  assert.equal(ws.sent.filter(isFrame).length, 1);
  // Not one block of the voice was left out.
  assert.equal(ws.sent.length, blocks + 2);
});
test("a frame that waits is dropped, and the newest goes when there is room", async (t) => {
  const { bot } = await start(t, 10);
  const { screen, ws } = bot;
  screen.close = () => clearTimeout(screen.timer);
  await screen.update(false, true);
  const seen = screen.previous;
  assert.equal(ws.sent.filter(isFrame).length, 1);
  ws.stuck = true;
  ws.bufferedAmount = 200 * 1024;
  for (let i = 0; i < 5; i++) await screen.update(false, true);
  assert.equal(ws.sent.filter(isFrame).length, 1);
  assert.equal(screen.previous, seen, "the model hasn't seen another one");
  assert.equal(screen.interval, 4000);
  // What the person asked needs its frame now, crowded or not.
  assert.ok(await screen.update(true));
  await screen.update();
  assert.equal(ws.sent.filter(isFrame).length, 2);
  ws.bufferedAmount = 0;
  screen.lastSent = -Infinity;
  await screen.update(false, true);
  const frames = ws.sent.filter(isFrame);
  assert.equal(frames.length, 3);
  assert.ok(frames.at(-1).includes(screen.previous.slice(jpeg.length)));
  assert.ok(screen.interval < 4000);
});
test("a line that is completely stuck still ends the session", async (t) => {
  const { bot, errors } = await start(t, 10);
  bot.ws.stuck = true;
  bot.ws.bufferedAmount = 1024 * 1024 + 1;
  bot.audio(block(bot));
  assert.match(errors[0], /upload stalled/);
});
