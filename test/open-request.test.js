const test = require("node:test");
const assert = require("node:assert/strict");
const { openRequest, websiteFor } = require("../app/open-request");
const { desktopRequest } = require("../app/desktop-voice");
const { validate } = require("../app/commands");
const { indexStoreApps } = require("../app/windows-apps");

const visit = (text) => openRequest(text, "win32")?.url;
test("a website opens however the request is worded", () => {
  for (const text of [
    "open youtube",
    "Can you open YouTube?",
    "hey, can you please open the YouTube",
    "Please open up youtube for me.",
    "I want you to open YouTube",
    "I want to open youtube right now",
    "could you go to youtube please",
    "show me youtube",
    "youtube kholo",
    "यूट्यूब खोलो",
    "open the YouTube website",
  ])
    assert.equal(visit(text), "https://www.youtube.com/", text);
  assert.equal(visit("open my inbox"), "https://mail.google.com/");
  assert.equal(visit("open whatsapp web"), "https://web.whatsapp.com/");
  assert.equal(visit("open flipkart dot com"), "https://flipkart.com/");
  assert.equal(visit("open bluetooth settings"), "ms-settings:bluetooth");
  assert.equal(
    openRequest("open youtube in firefox", "win32").browser,
    "firefox",
  );
  assert.equal(openRequest("open bluetooth settings", "darwin"), undefined);
});
test("an installed app comes before the website of the same name", () => {
  for (const [text, app] of [
    ["can you open whatsapp", "whatsapp"],
    ["could you launch the calculator for me", "calculator"],
    ["please open up chrome browser", "chrome"],
  ])
    assert.deepEqual(
      openRequest(text, "win32"),
      { kind: "local", step: { action: "open", text: app } },
      text,
    );
  assert.equal(websiteFor("whatsapp").url, "https://web.whatsapp.com/");
  assert.equal(websiteFor("paint"), undefined);
});
test("a request with anything else in it is left alone", () => {
  for (const text of [
    "don't open youtube",
    "never open gmail",
    "open youtube and delete my history",
    "open the second video",
    "open youtube settings page of my channel",
    "how do I open youtube",
    "type open youtube",
    'type "open youtube"',
    "open evil.example/path?x=1",
    "open file.exe",
    "open youtube\nopen gmail",
  ])
    assert.notEqual(desktopRequest(text, "win32")?.kind, "visit", text);
});
test("the AI can open a known website by name, never an address", () => {
  const step = (text) =>
    validate([{ action: "open", text, effect: "none" }])[0];
  assert.equal(step("Netflix").text, "netflix");
  for (const text of ["https://evil.example/", "evil.com", "unknown thing"])
    assert.throws(() => step(text), /Unsupported app/);
});
test("Discord starts through Windows, other links with arguments do not", () => {
  const apps = indexStoreApps([
    { Name: "Discord", AppID: "com.squirrel.Discord.Discord" },
    { Name: "Odd", AppID: "C:\\odd.exe --run" },
  ]);
  assert.equal(apps.get("discord").updater, true);
  assert.equal(apps.get("odd"), null);
});
