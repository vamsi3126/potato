const test = require("node:test");
const assert = require("node:assert/strict");
const { StopKey, stopKey } = require("../app/stop-key");

function setup(options = {}) {
  const keys = new Map();
  const state = { active: false, stopped: 0, taken: [] };
  const key = new StopKey({
    key: stopKey("win32"),
    shortcuts: {
      isRegistered: (name) => keys.has(name),
      register: (name, run) => !options.busy && !!keys.set(name, run),
      unregister: (name) => keys.delete(name),
    },
    active: () => state.active,
    stop: () => state.stopped++,
    taken: (name) => state.taken.push(name),
  });
  return { key, keys, state };
}
test("Delete stops Potato only while there is something to stop", () => {
  const { key, keys, state } = setup();
  key.sync();
  assert.equal(keys.size, 0, "other apps keep the key");
  state.active = true;
  key.sync();
  key.sync();
  assert.deepEqual([...keys.keys()], ["Delete"]);
  keys.get("Delete")();
  assert.equal(state.stopped, 1);
  state.active = false;
  key.sync();
  assert.equal(keys.size, 0);
  assert.equal(stopKey("darwin").key, "Escape");
});
test("Potato can press Delete in an app without stopping itself", async () => {
  const { key, keys, state } = setup();
  state.active = true;
  key.sync();
  await key.lend("Delete", async () => {
    key.sync();
    assert.equal(keys.size, 0, "the app gets the key");
  });
  assert.equal(keys.size, 1);
  await key.lend("enter", async () => assert.equal(keys.size, 1));
  await assert.rejects(key.lend("delete", async () => assert.fail()));
  assert.equal(keys.size, 1, "taken back after a failure too");
});
test("a key that another app holds is reported once", () => {
  const { key, state } = setup({ busy: true });
  state.active = true;
  key.sync();
  key.sync();
  assert.deepEqual(state.taken, ["Delete"]);
});
