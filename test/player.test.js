const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const {
  Player,
  videoPage,
  videoRequest,
  asksPause,
  wrongAboutVideo,
  describe,
} = require("../app/player");
const { desktopRequest } = require("../app/desktop-voice");
const { emptyTab, navigateTab } = require("../app/browser-tabs");

test("full screen, pause and resume are understood for any video", () => {
  for (const [text, op] of [
    ["Switch the video to full screen.", "fullscreen"],
    ["switch the video to fullscreen", "fullscreen"],
    ["make it full screen", "fullscreen"],
    ["put the match in full screen", "fullscreen"],
    ["can you make the video full screen please", "fullscreen"],
    ["switch to full screen", "fullscreen"],
    ["exit full screen", "window"],
    ["switch the video back to normal", "window"],
    ["pause the match", "pause"],
    ["resume the stream", "play"],
  ]) {
    assert.equal(videoRequest(text)?.op, op, text);
    assert.equal(desktopRequest(text, "win32")?.op, op, text);
  }
  // These ask for something else, or for more than one thing.
  for (const text of [
    "play the match",
    "play India vs Sri Lanka in JioHotstar",
    "play the match in hotstar and make it full screen",
    "why did you pause the video",
    "you paused the video",
    "pause",
    "take a full screen screenshot",
  ])
    assert.equal(videoRequest(text), undefined, text);
});

test("only pages of video sites count as a video", () => {
  assert.ok(
    videoPage("India vs Sri Lanka: 2nd T20I Live | JioHotstar - Google Chrome"),
  );
  // A live match there leaves the site's name out.
  assert.ok(
    videoPage(
      "India vs Sri Lanka: 2nd T20I Live video streaming | India vs Sri Lanka 2026 - Google Chrome",
    ),
  );
  assert.ok(videoPage("Some song - YouTube - Google Chrome"));
  assert.ok(!videoPage("Inbox (19) - Gmail - Google Chrome"));
  assert.ok(!videoPage("New Tab - Google Chrome"));
});

test("a pause nobody asked for is told apart from one that was asked for", () => {
  for (const text of ["pause the video", "stop the match", "video roko"])
    assert.ok(asksPause(text), text);
  for (const text of [
    "switch the video to full screen",
    "you paused the video",
    "don't pause the video",
    "play the live match",
  ])
    assert.ok(!asksPause(text), text);
});

test("an answer about the video must agree with what the video does", () => {
  const paused = { playing: false, full: false },
    playing = { playing: true, full: false },
    full = { playing: true, full: true };
  // Both answers from the real report.
  assert.match(
    wrongAboutVideo(
      "No, the stream is running live. I haven't paused or stopped it at all.",
      paused,
    ),
    /is paused right now/,
  );
  assert.match(
    wrongAboutVideo(
      "I moved the mouse to show the player controls and successfully switched the video to full screen.",
      playing,
    ),
    /not in full screen/,
  );
  // The same words are fine when they are true.
  assert.equal(
    wrongAboutVideo(
      "The stream is running live. I haven't paused it.",
      playing,
    ),
    "",
  );
  assert.equal(wrongAboutVideo("The video is in full screen.", full), "");
  assert.equal(
    wrongAboutVideo("The video is paused. I'm sorry, I paused it.", paused),
    "",
  );
  assert.equal(
    wrongAboutVideo("I couldn't switch the video to full screen.", playing),
    "",
  );
  assert.match(wrongAboutVideo("The video is paused.", playing), /is playing/);
  assert.match(
    wrongAboutVideo("The video isn't in full screen.", full),
    /in full screen right now/,
  );
  // Nothing is known, or it is about something else.
  assert.equal(wrongAboutVideo("The video is playing.", null), "");
  assert.equal(wrongAboutVideo("The video is playing.", { full: false }), "");
  assert.equal(wrongAboutVideo("Sri Lanka are 8 for 0.", paused), "");
  assert.equal(
    describe(paused),
    "The video on this page is paused and not in full screen.",
  );
});

function helper(replies) {
  const sent = [];
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill() {
      child.killed = true;
    },
  });
  child.stdin.on("data", (data) => {
    sent.push(JSON.parse(data));
    const reply = replies.shift();
    if (reply) child.stdout.write(JSON.stringify(reply) + "\n");
  });
  return { child, sent };
}
test("the play state comes from Windows, for the right browser", async () => {
  const { child, sent } = helper([
    { states: ["Paused", "Playing"] },
    { states: ["Paused"] },
    { states: [] },
  ]);
  const player = new Player({ spawn: () => child });
  assert.equal(await player.ask("chrome"), true);
  assert.equal(await player.ask("edge", "pause"), false);
  assert.equal(await player.ask("chrome"), undefined);
  assert.equal(await player.ask("safari"), undefined);
  assert.deepEqual(sent, [
    { app: "^chrome", op: "state" },
    { app: "^msedge", op: "pause" },
    { app: "^chrome", op: "state" },
  ]);
  player.stop();
  assert.ok(child.killed);
});
test("a silent helper never holds up the work", async () => {
  const { child } = helper([]);
  const player = new Player({ spawn: () => child, limit: 20 });
  assert.equal(await player.ask("chrome"), undefined);
  assert.ok(child.killed);
});

test("an empty tab is recognized and a page can be opened in it", async () => {
  for (const name of ["New Tab", "New Tab - Google Chrome", "about:blank"])
    assert.ok(emptyTab(name), name);
  for (const name of [
    "New tab shortcuts - Google Chrome",
    "India vs Sri Lanka - Google Chrome",
    "",
  ])
    assert.ok(!emptyTab(name), name);
  const events = [];
  let title = "New Tab";
  await navigateTab(
    { window: "w", tabs: [{ id: "a", name: title, selected: true }] },
    null,
    {
      url: "https://www.hotstar.com/in/sports",
      check: async () => {},
      delay: async () => {},
      reader: {
        read: async () => ({
          window: "w",
          address: "bar",
          tabs: [{ id: "a", name: title, selected: true }],
        }),
      },
      type: async (url) => events.push(url),
      enter: async () => {
        events.push("enter");
        title = "Sports";
      },
    },
  );
  assert.deepEqual(events, ["https://www.hotstar.com/in/sports", "enter"]);
});
