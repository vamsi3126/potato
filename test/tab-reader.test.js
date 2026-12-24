const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { setTimeout: delay } = require("node:timers/promises");
const { tabReader } = require("../app/controls/windows");
const { closeTabs } = require("../app/browser-tabs");

// Wait for what should happen, not for a guessed time.
async function until(done) {
  for (let i = 0; i < 400 && !done(); i++) await delay(5);
  assert.ok(done(), "it never happened");
}
// A helper that answers only when told to.
function helper() {
  const started = [];
  const reader = tabReader(() => {
    const child = new EventEmitter();
    child.asked = [];
    child.stdout = new PassThrough();
    child.stdin = new EventEmitter();
    child.stdin.write = (line) => child.asked.push(JSON.parse(line));
    child.kill = () => (child.killed = true);
    child.answer = (value) => child.stdout.write(JSON.stringify(value) + "\n");
    started.push(child);
    return child;
  });
  return { reader, started };
}
test("a tab request waits for the one before it", async (t) => {
  const { reader, started } = helper();
  t.after(reader.stop);
  const first = reader.query({ n: 1 });
  const second = reader.query({ n: 2 });
  const third = reader.query({ n: 3 });
  const [child] = started;
  assert.deepEqual(child.asked, [{ n: 1 }]);
  child.answer({ a: 1 });
  assert.deepEqual(await first, { a: 1 });
  await until(() => child.asked.length > 1);
  assert.deepEqual(child.asked, [{ n: 1 }, { n: 2 }]);
  child.answer({ a: 2 });
  assert.deepEqual(await second, { a: 2 });
  await until(() => child.asked.length > 2);
  child.answer({ a: 3 });
  assert.deepEqual(await third, { a: 3 });
  assert.equal(started.length, 1);
});
test("giving up in the queue leaves the running request alone", async (t) => {
  const { reader, started } = helper();
  t.after(reader.stop);
  const first = reader.query({ n: 1 });
  const controller = new AbortController();
  const aborted = reader.query({ n: 2 }, controller.signal);
  const late = reader.query({ n: 3 }, undefined, 20);
  controller.abort();
  assert.equal(await aborted, null);
  assert.equal(await late, null);
  assert.ok(!started[0].killed);
  started[0].answer({ a: 1 });
  assert.deepEqual(await first, { a: 1 });
  await delay(60);
  assert.equal(started[0].asked.length, 1);
});
test("stopping drops everybody, and a stuck helper only its own", async (t) => {
  const { reader, started } = helper();
  t.after(reader.stop);
  const stuck = reader.query({ n: 1 }, undefined, 20);
  const next = reader.query({ n: 2 });
  assert.equal(await stuck, null);
  await until(() => started[1]?.asked.length);
  assert.ok(started[0].killed);
  assert.deepEqual(started[1].asked, [{ n: 2 }]);
  const waiting = reader.query({ n: 3 });
  reader.stop();
  assert.equal(await next, null);
  assert.equal(await waiting, null);
  await delay(60);
  assert.equal(started.length, 2);
});
test("closing a tab works while the screen is being read", async (t) => {
  const { reader, started } = helper();
  t.after(reader.stop);
  const snapshot = reader.query({ lookup: true }, undefined, 4000);
  const tab = (id, selected) => ({
    id,
    name: id,
    selected,
    close: [id === "a" ? 10 : 50, 5],
  });
  let tabs = [tab("a", false), tab("b", true)];
  const [child] = started;
  let at = 1;
  const serve = setInterval(() => {
    if (child.asked.length <= at) return;
    at++;
    child.answer({ window: 7, tabs });
  }, 2);
  t.after(() => clearInterval(serve));
  // Longer than all of the tries that used to give up at once.
  setTimeout(() => child.answer({ window: 7, controls: [] }), 900);
  await closeTabs(
    { action: "close_tab", text: "title:a" },
    {
      reader,
      check: async () => {},
      move: async () => {},
      click: async () => (tabs = [tab("b", true)]),
    },
  );
  assert.deepEqual(await snapshot, { window: 7, controls: [] });
  assert.equal(tabs.length, 1);
});
