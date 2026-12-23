const test = require("node:test");
const assert = require("node:assert/strict");
const {
  keysRequest,
  keysTarget,
  chords,
  table,
  programOf,
} = require("../app/app-keys");
const { desktopRequest } = require("../app/desktop-voice");
const { youtubeTitle } = require("../app/volume");

const win = (app, title = "Window", id = app) => ({ app, title, id });
const chrome = win("chrome.exe", "News - Google Chrome");
const edge = win("msedge.exe");
const firefox = win("firefox.exe");
const word = win("winword.exe");
const video = win("chrome.exe", "Song - YouTube - Google Chrome", "video");
const keys = (text, front, list = [front]) => {
  const task = keysRequest(text, "win32");
  assert.ok(task, text);
  return keysTarget(task, front, list, youtubeTitle);
};
test("the same words use the keys of the app in front", () => {
  for (const [text, front, want] of [
    ["open an incognito window", chrome, "ctrl+shift+n"],
    ["open a private window", edge, "ctrl+shift+n"],
    ["can you open a private window", firefox, "ctrl+shift+p"],
    ["duplicate this tab", edge, "ctrl+shift+k"],
    ["duplicate this tab", chrome, "ctrl+l alt+enter"],
    ["reading mode", firefox, "ctrl+alt+r"],
    ["go to line", win("code.exe"), "ctrl+g"],
    ["save as", word, "f12"],
    ["save as", win("notepad.exe"), "ctrl+shift+s"],
    ["copy this", word, "ctrl+c"],
    ["copy this", win("windowsterminal.exe"), "ctrl+shift+c"],
    ["go full screen", chrome, "f11"],
    ["start the slideshow", win("powerpnt.exe"), "f5"],
    ["clipboard history dikhao", word, "meta+v"],
  ])
    assert.equal(keys(text, front)?.keys, want, text + " in " + front.app);
});
test("a named app is used even when another one is in front", () => {
  const plan = keys("open history in firefox", word, [word, chrome, firefox]);
  assert.equal(plan.win, firefox);
  assert.equal(keys("show chrome downloads", word, [word, chrome]).win, chrome);
  // History can only mean a browser. "Heading 1" stays with the app in front.
  assert.equal(keys("show my browsing history", word, [word, edge]).win, edge);
  assert.equal(keys("heading 1", chrome, [chrome, word]), undefined);
  assert.equal(keys("mute this tab", chrome), undefined);
});
test("video keys go to the YouTube player only", () => {
  const plan = keys("make the video full screen", word, [word, chrome, video]);
  assert.deepEqual([plan.keys, plan.win, plan.player], ["f", video, true]);
  assert.equal(keys("toggle captions", chrome, [chrome]), undefined);
});
test("other sentences are not shortcuts", () => {
  for (const text of [
    "don't save",
    "save me some time",
    "print money",
    "copy this to my friend",
    "paste it and send",
    "delete my browsing history",
    "type save as",
    "open downloads",
  ])
    assert.notEqual(desktopRequest(text, "win32")?.kind, "keys", text);
  assert.equal(keysRequest("open history", "darwin"), undefined);
});
test("every shortcut can be typed, and none closes, locks or deletes", () => {
  const seen = new Set();
  for (const [words, apps] of table) {
    for (const word of words.split("|")) {
      assert.ok(!seen.has(word), "said twice: " + word);
      seen.add(word);
    }
    for (const [app, value] of Object.entries(apps)) {
      if (app === "find") continue;
      assert.ok(
        chords(value)
          .flat()
          .every((code) => code > 0 && code < 255),
      );
      for (const chord of value.split(" "))
        if (app !== "word")
          assert.doesNotMatch(
            chord,
            /^(?:alt\+f4|ctrl\+(?:shift\+)?w|(?:shift\+)?delete|meta\+l|ctrl\+enter)$/,
            words,
          );
    }
  }
  assert.equal(programOf("CHROME.EXE"), "chrome");
  assert.equal(programOf("unknown.exe"), undefined);
});
