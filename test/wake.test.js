const test = require("node:test"),
  assert = require("node:assert/strict");
const { Listener } = require("../app/wake");
const { local } = require("../app/commands");
test("live wake accepts a named shortcut but never arms unprefixed follow-ups", () => {
  const s = new Listener();
  assert.equal(s.hear("Hey Potato, open Chrome", 1, true), "open chrome");
  assert.equal(s.hear("open calculator", 2, true), undefined);
  assert.equal(s.hear("Hey Potato", 3, true), "wake");
  assert.equal(s.hear("stop", 4, true), "stop");
});
test("standby ignores incidental commands", () => {
  const s = new Listener();
  assert.equal(s.hear("open chrome"), undefined);
  assert.equal(s.hear("hey potato don't open chrome"), undefined);
});
test("wake and follow-ups expire after silence", () => {
  const s = new Listener();
  assert.equal(s.hear("Okay Potato", 0), "wake");
  assert.equal(s.hear("open calculator", 29000), "open calculator");
  assert.equal(s.hear("scroll down", 46000), "scroll down");
  assert.equal(s.hear("open chrome", 76001), undefined);
});
test("combined, capability question, sleep and stop", () => {
  const s = new Listener();
  assert.equal(s.hear("Hey Potato, notepad kholo"), "open notepad");
  assert.equal(s.hear("what can you do"), "help");
  assert.equal(s.hear("go to sleep"), "sleep");
  assert.equal(s.hear("open notepad"), undefined);
  assert.equal(s.hear("stop"), "stop");
});
test("only known non-destructive shortcuts accepted", () => {
  const s = new Listener();
  s.hear("hey potato");
  for (const x of [
    "open notepad",
    "open calculator",
    "open chrome",
    "scroll down",
    "scroll up",
  ])
    assert.ok(local(s.hear(x)));
  for (const x of ["click", "type yes", "press enter", "delete", "send"])
    assert.equal(s.hear(x), undefined);
});

test("Hi Potato and Hello Potato wake Potato too", () => {
  const { Listener } = require("../app/wake");
  const listener = new Listener();
  assert.equal(listener.hear("Hi Potato", 0), "wake");
  assert.equal(listener.hear("hello potato open notepad", 1), "open notepad");
});

test("sound-alikes and talk about potatoes never wake it", () => {
  const { decoys } = require("../app/wake.json");
  for (const text of [...decoys, "potato recipes", "I like hey potato"]) {
    assert.equal(new Listener().hear(text, 0), undefined, text);
    assert.equal(new Listener().hear(text, 0, true), undefined, text);
  }
});
test("every spoken shortcut reaches a real local command", () => {
  const { commands } = require("../app/wake.json");
  const { search } = require("../app/potato-commands");
  const { numberCommand } = require("../app/controls/numbers");
  for (const name of Object.keys(commands))
    if (!["help", "sleep", "stop"].includes(name))
      assert.ok(local(name) || search(name) || numberCommand(name), name);
});
test("only a greeting or a comma marks the name in a typed request", () => {
  const { translateCommand } = require("../app/potato-commands");
  assert.equal(translateCommand("potato recipes"), "potato recipes");
  assert.equal(translateCommand("Hey Potato open chrome"), "open chrome");
  assert.equal(translateCommand("Potato, open chrome"), "open chrome");
});

test("the listener knows other ways to say Potato, and stays on", () => {
  const { sounds, decoys, wake } = require("../app/wake.json");
  assert.ok(sounds.length >= 3);
  // Sounds use the phone set of Windows speech, or the listener can't start.
  for (const sound of sounds) assert.match(sound, /^p( [a-z]{1,2})+$/);
  for (const phrase of decoys) assert.ok(!wake.includes(phrase), phrase);
  const script = require("node:fs").readFileSync(
    require.resolve("../app/wake.ps1"),
    "utf8",
  );
  assert.match(script, /RecognizeMode\]::Multiple/);
  assert.match(script, /'AdaptationOn',0/);
});
