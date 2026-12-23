const test = require("node:test");
const assert = require("node:assert/strict");
const { desktopRequest } = require("../app/desktop-voice");
const { volumePresses, youtubeTitle } = require("../app/volume");

test("volume requests for YouTube never mean the laptop", () => {
  for (const [text, where, direction, extra] of [
    ["decrease the sound in YouTube", "youtube", -1],
    ["Can you reduce the YouTube volume please", "youtube", -1],
    ["turn up the volume on this video", "youtube", 1],
    ["increase YouTube's volume by 20%", "youtube", 1, { by: 20 }],
    ["set the YouTube volume to 50 percent", "youtube", 0, { to: 50 }],
    ["YouTube ki awaaz kam karo", "youtube", -1],
    ["यूट्यूब की आवाज़ कम कर दो", "youtube", -1],
    ["volume down", "any", -1],
    ["turn down the laptop volume", "laptop", -1],
  ])
    assert.deepEqual(
      desktopRequest(text),
      { kind: "browser_control", op: "volume", where, direction, ...extra },
      text,
    );
});
test("anything else in the sentence is left to the AI", () => {
  for (const text of [
    "don't decrease the volume",
    "decrease the volume and send mail",
    "increase the volume by",
    "volume",
    "search for sound of music on youtube",
    "decrease the microphone volume",
    "how do I lower the volume",
    "volume up and down",
  ])
    assert.notEqual(desktopRequest(text)?.op, "volume", text);
});
test("each key is worth its share, and a set level starts from silence", () => {
  assert.deepEqual(volumePresses({ direction: -1 }, 5), ["down", "down"]);
  assert.equal(volumePresses({ direction: 1, by: 20 }, 5).length, 4);
  const half = volumePresses({ to: 50 }, 5);
  assert.equal(half.filter((k) => k === "down").length, 20);
  assert.equal(half.filter((k) => k === "up").length, 10);
  assert.ok(volumePresses({ to: 100 }, 5).every((k) => k === "up"));
});
test("only a YouTube tab counts as YouTube", () => {
  assert.ok(youtubeTitle("(3) A song - YouTube - Google Chrome"));
  assert.ok(youtubeTitle("YouTube"));
  assert.ok(!youtubeTitle("How YouTube works - Wikipedia - Google Chrome"));
});
