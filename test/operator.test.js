const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { Attempts } = require("../app/evidence");
const { Gemini } = require("../app/gemini");
const { Guard, isSeat } = require("../app/controls/guard");
const { createAdapter } = require("../app/controls/windows");
const { cleanName, nameScore } = require("../app/controls/map");
const { strayTaskbar } = require("../app/desktop-state");
const { notLive, websiteFor } = require("../app/open-request");
const { local, validate } = require("../app/commands");
const {
  profileRequest,
  profileDirectory,
  ProfileChoice,
  opensChrome,
  asksProfile,
} = require("../app/chrome-profiles");
const { openRequest } = require("../app/open-request");
const { defaults } = require("../app/providers");

const bounds = { x: 0, y: 0, width: 1000, height: 1000 };
const noop = async () => {};
const control = (name, role, x, y, id = name) => ({
  id,
  name,
  role,
  x: x - 40,
  y: y - 20,
  width: 80,
  height: 40,
});
function hands({ controls = [], frames = [], window = () => 7 } = {}) {
  let last = "before";
  const guard = new Guard({
    bounds: () => bounds,
    access: {
      close() {},
      run: async (method) =>
        method === "snapshot" ? { window: "w", controls } : true,
    },
    read: async () => (last = frames.shift() ?? last),
    patchMatches: (a, b) => a === b,
    approve: async () => assert.fail("hands-free never asks"),
    showLabel() {},
    delay: noop,
    reviewMode: () => "never",
    activeWindow: window,
  });
  return guard;
}

test("a moving page never holds back Enter or typing, another window does", async () => {
  let front = 7;
  const guard = hands({
    frames: ["banner1", "banner2", "banner3"],
    window: () => front,
  });
  await guard.observe("before");
  for (const step of [
    { action: "type", text: "Hyderabad", effect: "none" },
    { action: "press", text: "enter", effect: "none" },
  ])
    await guard.before(step, noop);
  front = 8;
  await assert.rejects(
    guard.before({ action: "press", text: "enter", effect: "none" }, noop),
    (e) => e.changed === true,
  );
});

test("a slow page counts as a result, and a focused text box is no failure", async () => {
  const click = { action: "click", x: 500, y: 500, effect: "none" };
  const slow = hands({
    controls: [control("Online Java Compiler", "link", 500, 500)],
    frames: ["before", "before", "before", "before", "before", "page"],
  });
  await slow.observe("before");
  assert.match(await slow.after(click, false), /screen changed/);
  assert.equal(slow.unverified, false);
  const box = hands({ controls: [control("Search", "field", 500, 500)] });
  await box.observe("before");
  assert.match(await box.after(click, true), /text box was clicked/);
  assert.equal(box.unverified, false);
  // A button that does nothing is still reported.
  const dead = hands({ controls: [control("Go", "button", 500, 500)] });
  await dead.observe("before");
  assert.match(await dead.after(click, false), /No visible change/);
  assert.equal(dead.unverifiedClick, true);
});

test("a visible label that differs from the accessible name is still clicked", async () => {
  const at = (x, target) => ({ action: "click", x, y: 500, target });
  const guard = hands({
    controls: [
      control("Open Alex's profile", "button", 200, 500),
      control("Delete", "button", 500, 500),
      control("Asha", "button", 950, 40),
    ],
  });
  await guard.observe("before");
  const first = await guard.aim(at(205, "first profile"));
  assert.equal(first.x, 205);
  // Never something serious that has another name.
  await assert.rejects(guard.aim(at(500, "Next")), (e) => e.changed);
  // The same words on a far toolbar button don't pull the click there.
  const row = await guard.aim(at(700, "Asha"));
  assert.equal(row.x, 700);
  assert.equal(await guard.refind(at(700, "Asha"), noop), null);
});

test("a suggestion is clicked although a banner behind it covers the same place", async () => {
  // Windows finds the suggestion at that point, never the banner.
  const seen = [];
  let close = true;
  const guard = hands({
    controls: [
      { ...control("Big offer", "link", 500, 500), x: 0, width: 1000 },
    ],
  });
  const { run } = guard.access;
  guard.access.run = async (method, options) =>
    method === "matches" ? false : run(method, options);
  guard.read = async () => "banner" + seen.push(1);
  guard.patchMatches = (a, b, step, row) => a === b || (!!row && close);
  await guard.observe("before");
  const step = { action: "click", x: 480, y: 505, target: "Bhimavaram" };
  const at = await guard.aim(step);
  const point = { x: 480, y: 505 };
  await guard.recheck(
    await guard.before(at, noop, { usePointer: true }),
    at,
    point,
  );
  // The row itself changed: look again before clicking.
  const ready = await guard.before(at, noop, { usePointer: true });
  close = false;
  await assert.rejects(guard.recheck(ready, at, point), (e) => e.changed);
  // A control with the right name is still held to its identity.
  close = true;
  const named = { ...step, target: "Big offer" };
  const offer = await guard.before(named, noop, { usePointer: true });
  await assert.rejects(guard.recheck(offer, named, point), (e) => e.changed);
});

// A drawn seat map with 3 tickets, as on BookMyShow: a click on a free seat
// chooses it and the next two, a click on a chosen one clears them all.
function seatMap() {
  const row = ["C7", "C8", "C9", "C10", "C11", "C12"];
  let filled = [];
  const place = (name) => ({
    action: "click",
    x: 500 + 20 * row.indexOf(name),
    y: 300,
    target: name,
  });
  const guard = hands();
  guard.read = async () => "seats:" + filled.join();
  guard.patchMatches = (a, b, step, close) => {
    const name = row[Math.round((step.x - 500) / 20)];
    const has = (frame) => frame.slice(6).split(",").includes(name);
    return close === "box" ? has(a) === has(b) : a === b;
  };
  const click = async (name, works = true) => {
    const at = await guard.aim(place(name));
    await guard.recheck(await guard.before(at, noop, { usePointer: true }), at);
    if (works)
      filled = filled.includes(name)
        ? []
        : row.slice(row.indexOf(name), row.indexOf(name) + 3);
    return guard.after(at, false);
  };
  return { guard, click, filled: () => filled };
}
test("choosing C7, C8 and C9 never clears the seats the first click chose", async () => {
  const { guard, click, filled } = seatMap();
  await guard.observe("seats:");
  assert.match(
    await click("C7"),
    /^The screen changed\..*all the seats together/,
  );
  for (const seat of ["C8", "C9"])
    await assert.rejects(click(seat), (e) => /already changed/.test(e.recover));
  assert.deepEqual(filled(), ["C7", "C8", "C9"]);
  // Another free seat is still a normal click.
  await click("C10");
  assert.deepEqual(filled(), ["C10", "C11", "C12"]);
  // Asked to remove a seat in a new request, Potato can.
  guard.reset();
  await guard.observe("seats:" + filled().join());
  await click("C11");
  assert.deepEqual(filled(), []);
});

test("a seat click without effect is never called unavailable", async () => {
  const { guard, click } = seatMap();
  await guard.observe("seats:");
  assert.match(
    await click("C7", false),
    /^No visible change near the click.*does not mean the seat is unavailable/,
  );
  for (const name of ["C7", "aa12", "Seat C7", "Row C, Seat 7", "seat 14"])
    assert.ok(isSeat(name), name);
  for (const name of [
    "02:30 PM",
    "3 Tickets",
    "Pay ₹ 450",
    "Search",
    "",
    undefined,
  ])
    assert.ok(!isSeat(name), name);
});

test("a profile button is clicked although the aim was low, on the taskbar", async () => {
  // Claude's profile button, right above the weather on the taskbar.
  const profile = {
    ...control("AshaR · Pro \ue001", "button", 95, 920, "profile"),
    x: 5,
    y: 903,
    width: 180,
    height: 33,
  };
  const other = control("Get apps and extensions", "link", 330, 920);
  const guard = hands({ controls: [profile, other] });
  await guard.observe("before");
  const low = (target) => ({ action: "click", x: 46, y: 962, target });
  for (const target of [
    "AshaR",
    "Asha R",
    "AshaR · Pro",
    "AshaR profile icon",
    "Asha R profile button",
  ]) {
    const at = await guard.aim(low(target));
    assert.equal(Math.round(at.y), 920, target);
    assert.equal(Math.round(at.x), 95, target);
  }
  // Similar words never move a click onto something else.
  for (const [name, target] of [
    ["Delete chat", "Delete account"],
    ["Close window", "Close tab"],
    ["Profile settings", "profile icon"],
    ["Ashanti", "Asha profile"],
    ["More", "More options menu"],
    ["Work profile", "Home profile"],
  ])
    assert.notEqual(nameScore(name, target), 1, name + " / " + target);
});

test("an invisible mark in a button's name doesn't hide the button", () => {
  for (const mark of ["\u200b", "\u2060", "\ufeff", "\ue001"])
    assert.ok(nameScore(cleanName("AshaR · Pro " + mark), "Asha R") > 0);
  assert.equal(cleanName("pass\u200bword"), "");
  assert.equal(cleanName("Pay\u202eyaP"), "");
});

test("a click meant for the app never lands on the taskbar", () => {
  const work = { x: 0, y: 0, width: 1000, height: 947 };
  const stray = (target, y = 962, request = "check my plan in Claude") =>
    strayTaskbar({ action: "click", x: 46, y, target }, bounds, work, request);
  assert.ok(stray("profile icon"));
  assert.ok(stray(undefined));
  assert.ok(!stray("profile icon", 920));
  // What is really on the taskbar can still be clicked.
  for (const target of ["Weather", "Start", "Show hidden icons", "Battery"])
    assert.ok(!stray(target), target);
  assert.ok(!stray("24°C Mostly cloudy", 962, "open the weather"));
});

test("Gmail's Send button is found, never the arrow beside it", async () => {
  const send = control(
    "Send \u202a(Ctrl-Enter)\u202c",
    "button",
    140,
    910,
    "s",
  );
  const more = { ...control("More send options", "button", 190, 910, "m") };
  more.x = 181;
  more.width = 20;
  const controls = [send, more];
  const guard = hands({ controls, frames: ["before", "after"] });
  await guard.observe("before");
  const step = {
    action: "click",
    x: 178,
    y: 912,
    target: "Send",
    effect: "send",
  };
  const at = await guard.aim(step);
  assert.equal(at.x, 140);
  // The message closes, and "Message sent" is only plain text on the page.
  controls.splice(0, 2, control("Inbox", "link", 100, 200));
  assert.match(await guard.after(at, false), /Never click Send again/);
  assert.equal(guard.unverified, false);
  // While the message is still open, nothing is claimed.
  const stuck = hands({ controls: [send, more], frames: ["before", "after"] });
  await stuck.observe("before");
  assert.match(await stuck.after(at, false), /No visible change/);
  assert.equal(stuck.unverified, true);
  // Marks that reverse the letters still hide a name.
  assert.equal(cleanName("Send \u202e(evil)"), "");
});

test("a control that grows under the pointer is still the same control", async () => {
  const id = "a".repeat(64);
  const saved = { ...control("Profile", "button", 100, 100), id };
  const run = (change, options) =>
    createAdapter(() => {}, {
      query: async () => ({ window: id, controls: [{ ...saved, ...change }] }),
    }).matches({ window: id, control: saved, ...options });
  const point = { x: 100, y: 100 };
  assert.equal(await run({ width: 96, height: 48 }, { point }), true);
  assert.equal(await run({ width: 96 }), false);
  assert.equal(await run({ name: "Other" }, { point }), false);
  assert.equal(await run({ id: "b".repeat(64) }, { point }), false);
});

test("only a send, payment or deletion stops the task after a duplicate", () => {
  const attempts = new Attempts();
  const type = { action: "type", text: "Hyderabad", effect: "none" };
  attempts.claim(type);
  assert.throws(() => attempts.claim(type), /Duplicate/);
  assert.equal(attempts.unknown, false);
  // After clicking into the right box the same words may be typed there.
  attempts.claim({ action: "click", target: "Search box", effect: "none" });
  assert.equal(attempts.claim(type), true);
  const run = { action: "click", target: "Run", effect: "run" };
  attempts.claim(run);
  attempts.claim({ ...type, text: "fixed code" });
  assert.equal(attempts.claim(run), true);
  assert.equal(attempts.grave, false);
  const pay = { action: "click", target: "Pay now", effect: "pay" };
  attempts.claim(pay);
  assert.equal(attempts.grave, true);
  attempts.claim({ action: "click", target: "Next", effect: "none" });
  assert.throws(() => attempts.claim(pay), /Duplicate/);
  assert.equal(attempts.unknown, true);
});

test("Chrome opens straight in the requested profile", () => {
  for (const text of [
    "open google chrome with first profile",
    "Open Chrome with the first profile.",
    "open chrome profile 1",
    "open the 1st profile in chrome",
    "chrome ko pehle profile ke saath kholo",
  ])
    assert.deepEqual(
      local(text, "auto", "win32"),
      { action: "open", text: "chrome", profile: "1" },
      text,
    );
  // A guessed name is left to the model.
  assert.equal(profileRequest("open chrome with my work account"), undefined);
  assert.equal(profileRequest("chrome profile work", true), "work");
  assert.equal(local("open chrome", "auto", "win32").profile, undefined);
  if (process.platform === "win32")
    assert.deepEqual(validate([{ action: "open", text: "Chrome profile 2" }]), [
      { action: "open", text: "chrome", profile: "2" },
    ]);
  const state = JSON.stringify({
    profile: {
      profiles_order: ["Profile 3", "Default", "../evil"],
      info_cache: {
        Default: { name: "Home" },
        "Profile 3": { name: "Work" },
        "../evil": { name: "Evil" },
      },
    },
  });
  const find = (name) => profileDirectory(name, () => state);
  assert.equal(find("1"), "Profile 3");
  assert.equal(find("home"), "Default");
  assert.throws(() => find("3"), /only 2 profiles/);
  assert.throws(() => find("evil"), /No Chrome profile/);
});

function chromeWith(names, now = () => 0) {
  const folders = names.map((_, i) => (i ? "Profile " + i : "Default"));
  return new ProfileChoice({
    now,
    read: () =>
      JSON.stringify({
        profile: {
          profiles_order: folders,
          last_used: folders[2],
          info_cache: Object.fromEntries(
            folders.map((folder, i) => [folder, { name: names[i] }]),
          ),
        },
      }),
  });
}
const openChrome = {
  kind: "local",
  step: { action: "open", text: "chrome" },
};
test("Chrome without a profile asks which one and understands the answer", () => {
  let time = 0;
  const choice = chromeWith(["Home", "Work Mail", "Asha", "Test"], () => time);
  assert.equal(choice.match("the second one"), undefined);
  const question = choice.ask(openChrome, ["search for cats"]);
  assert.equal(
    question,
    "Chrome has 4 profiles. Which one do you want? 1. Home, 2. Work Mail, 3. Asha, 4. Test",
  );
  assert.ok(asksProfile(question));
  for (const [answer, profile] of [
    ["2", "2"],
    ["The second one.", "2"],
    ["second profile", "2"],
    ["profile one", "1"],
    ["one", "1"],
    ["number three please", "3"],
    ["dusra wala", "2"],
    ["Asha", "3"],
    ["open Asha's", undefined],
    ["open the work one", "2"],
    ["Work Mail", "2"],
    ["the last one", "4"],
    ["any", "3"],
    ["five", undefined],
    ["open chrome", undefined],
    ["scroll down", undefined],
    ["open notepad", undefined],
  ])
    assert.equal(choice.pick(answer), profile, answer);
  assert.deepEqual(choice.match("the second one"), {
    kind: "local",
    step: { action: "open", text: "chrome", profile: "2" },
    rest: ["search for cats"],
  });
  time = 301000;
  assert.equal(choice.match("the second one"), undefined);
  // With one profile there is nothing to choose.
  assert.equal(chromeWith(["Home"]).ask(openChrome), undefined);
  // The AI goes on by itself when Chrome was only a step of its work.
  time = 0;
  choice.ask();
  assert.equal(choice.match("second"), undefined);
  assert.equal(choice.pick("second"), "2");
});

test("the Chrome profile is asked for once, never in the middle of the work", () => {
  const choice = chromeWith(["Home", "Work Mail", "Asha", "Test"]);
  const closed = { open: false, alone: false },
    opened = { open: true, alone: false },
    alone = { open: false, alone: true };
  // Chrome is only a means here: use the profile it had last.
  assert.equal(choice.decide("play the match in hotstar", closed), "3");
  assert.equal(choice.decide("play the match in hotstar", opened), undefined);
  // Asked for Chrome itself, so ask. The answer opens it.
  assert.equal(choice.decide("open chrome", alone), "ask");
  assert.ok(choice.ask());
  assert.equal(choice.decide("the second one", closed), "2");
  choice.choose("2");
  for (const words of [
    "the second one",
    "play the match in hotstar",
    "open chrome and play the match",
  ]) {
    assert.equal(choice.decide(words, opened), undefined, words);
    assert.equal(choice.decide(words, closed), "2", words);
  }
  // Another profile can still be asked for.
  assert.equal(
    choice.decide("open chrome with another profile", opened),
    "ask",
  );
  assert.equal(choice.decide("open chrome with profile 4", opened), "4");
});

test("a request for a live match never opens highlights or clips", () => {
  const live = "play the India vs Sri Lanka live match in JioHotstar";
  for (const name of [
    "India vs Sri Lanka: 3rd ODI, Highlights",
    "17m India vs Sri Lanka: 2nd ODI",
    "IND Set SL a Target of 1924mIND Set SL a Target of 192",
    "Top Knocks",
  ]) {
    assert.ok(notLive(live, name), name);
    assert.ok(notLive(live, "Watch", name), name);
    assert.ok(!notLive("play the India vs Sri Lanka highlights", name));
    assert.ok(!notLive("play the live match or its highlights", name));
    assert.ok(!notLive("open the document", name));
  }
  for (const name of [
    "Watch Now",
    "IND vs SL 2nd T20I LIVE",
    "India vs Sri Lanka,TOURNAMENT",
    "Sports",
    undefined,
  ])
    assert.ok(!notLive(live, name), name);
});

test("JioHotstar's Sports page and search open by name", () => {
  assert.equal(
    websiteFor("hotstar sports").url,
    "https://www.hotstar.com/in/sports",
  );
  assert.equal(
    websiteFor("jiohotstar search koffee with karan").url,
    "https://www.hotstar.com/in/explore?search_query=koffee%20with%20karan",
  );
  assert.equal(websiteFor("hotstar").page, undefined);
});

test("an answer goes on with the first request instead of starting again", async (t) => {
  const { bot, answers, say, last } = await operator(t);
  const question = "There is a T20 and an ODI. Which one do you want?";
  await bot.ask("play India vs Sri Lanka in JioHotstar");
  await say(question);
  assert.deepEqual(answers, [question]);
  await bot.ask("the T20 one");
  assert.match(bot.turn.asked, /^play India vs Sri Lanka in JioHotstar/);
  assert.match(bot.turn.asked, /the T20 one/);
  assert.match(last(), /Go on with the user's first request/);
  // Asking the same again is not spoken. The work goes on.
  await say("Which one do you want, the T20 or the ODI?");
  assert.equal(answers.length, 1);
  assert.ok(bot.turn);
});

test("Potato never asks what to do right after an answer", async (t) => {
  for (const reply of [
    "What would you like me to do?",
    "Chrome is open. What do you want to do next?",
    "How can I help you?",
  ]) {
    const { bot, answers, say, last } = await operator(t);
    await bot.ask("play India vs Sri Lanka in JioHotstar");
    await say("There is a T20 and an ODI. Which one do you want?");
    await bot.ask("the T20 one");
    await say(reply);
    assert.equal(answers.length, 1, reply);
    assert.match(last(), /already answered/);
    // Something it really needs to know still reaches the person.
    await say("Which language, Telugu or Hindi?");
    assert.equal(answers.length, 2, reply);
  }
});

test("a wrong claim about the video is corrected before the turn ends", async (t) => {
  let playing = false;
  const { bot, answers, say, last } = await operator(t, {
    checkClaim: async (reply) =>
      require("../app/player").wrongAboutVideo(reply, { playing, full: false }),
  });
  await bot.ask("did you pause the video");
  await say("No, the stream is running live. I haven't paused it at all.");
  assert.deepEqual(answers, []);
  assert.match(last(), /The video is paused right now/);
  playing = true;
  await say("Sorry, I had paused the video. It is playing again.");
  assert.equal(answers.length, 1);
});

test("a new request after a question is not taken for its answer", async (t) => {
  const { bot, say } = await operator(t);
  await bot.ask("play India vs Sri Lanka in JioHotstar");
  await say("There is a T20 and an ODI. Which one do you want?");
  await bot.ask("open notepad");
  assert.equal(bot.turn.resume, null);
  assert.equal(bot.turn.asked, "open notepad");
});

test("an answer that is spoken in pieces still belongs to its question", async (t) => {
  const { bot, say } = await operator(t);
  await bot.ask("play India vs Sri Lanka in JioHotstar");
  await say("There is a T20 and an ODI. Which one do you want?");
  const turn = bot.begin();
  bot.expect(turn, "the T20");
  bot.expect(turn, "the T20 match please");
  assert.match(turn.asked, /^play India vs Sri Lanka.*the T20 match please\)$/);
});

test("profiles with the same name are told apart, or asked for by number", () => {
  const names = ["Asha", "Work", "asha"];
  const choice = chromeWith(names);
  const { read } = choice;
  choice.read = () => {
    const state = JSON.parse(read());
    state.profile.info_cache.Default.gaia_name = "Asha Rao";
    state.profile.info_cache["Profile 1"].gaia_name = "Unneeded";
    state.profile.info_cache["Profile 2"].gaia_name = "Asha Studio";
    return JSON.stringify(state);
  };
  const question = choice.ask(openChrome);
  assert.match(
    question,
    /1\. Asha \(Asha Rao\), 2\. Work, 3\. asha \(Asha Studio\)$/,
  );
  assert.equal(choice.pick("asha"), undefined);
  assert.equal(choice.pick("asha studio"), "3");
  assert.equal(choice.pick("the studio one"), "3");
  const again = choice.match("asha");
  assert.equal(
    again.message,
    "2 Chrome profiles have that name. Which number do you want: 1 or 3?",
  );
  assert.ok(asksProfile(again.message));
  assert.equal(choice.match("3").step.profile, "3");
});

test("a number is the place in the list, not a part of a name", () => {
  const choice = chromeWith(["Person 2", "Work", "Person 1"]);
  choice.ask(openChrome);
  assert.equal(choice.pick("1"), "1");
  assert.equal(choice.pick("number two"), "2");
  assert.equal(choice.pick("person 1"), "3");
});

test("a plan asks once and fills in only its Chrome step", () => {
  const choice = chromeWith(["Home", "Work"]);
  const notepad = { kind: "local", step: { action: "open", text: "notepad" } };
  choice.ask({ kind: "plan", steps: [notepad, openChrome] });
  assert.deepEqual(choice.match("work"), {
    kind: "plan",
    steps: [
      notepad,
      { kind: "local", step: { ...openChrome.step, profile: "2" } },
    ],
  });
});

test("a profile that was already named is not asked for", () => {
  const choice = chromeWith(["Home", "Work Mail"]);
  const named = (text) => choice.mentioned(text);
  assert.equal(named("open chrome with my work mail account and check"), "2");
  assert.equal(named("open chrome in the first profile and search cats"), "1");
  assert.equal(named("open chrome profile 2 and search cats"), "2");
  assert.equal(named("open chrome and search for work mail"), undefined);
  for (const text of [
    "Open Chrome.",
    "chrome kholo",
    "please open google chrome and search cats",
  ])
    assert.ok(opensChrome(text), text);
  for (const text of ["open gmail in chrome", "close chrome", "check my email"])
    assert.ok(!opensChrome(text), text);
});

test("BookMyShow opens by name", () => {
  assert.equal(
    openRequest("open book my show", "win32").url,
    "https://in.bookmyshow.com/",
  );
});

const image = "data:image/jpeg;base64,Ymx1ZQ==";
class Socket extends EventEmitter {
  readyState = 1;
  sent = [];
  send(json) {
    this.sent.push(JSON.parse(json));
  }
  close() {}
}
async function operator(t, options = {}) {
  const actions = [],
    answers = [];
  const bot = new Gemini(
    "google-test",
    {
      provider: "gemini",
      model: defaults.gemini,
      preferences: "",
      frame: async () => image,
      arm() {},
      cancel() {},
      status() {},
      settle: () => true,
      error: (e) => assert.fail(e),
      done: (text) => answers.push(text),
      act: async (steps) => {
        actions.push(steps);
        return "The screen changed.";
      },
      ...options,
    },
    Socket,
  );
  t.after(() => bot.close());
  const ready = bot.voiceReady();
  bot.ws.emit("open");
  bot.ws.emit("message", JSON.stringify({ setupComplete: {} }));
  await ready;
  const say = async (reply) => {
    // The model turn that made the call closes before its follow-up.
    if (bot.turn.toolTurn) await bot.receive({ done: true });
    await bot.receive({ delta: reply });
    await bot.receive({ done: true });
  };
  const call = (id, ...steps) =>
    bot.receive({ calls: [{ id, name: "desktop", args: { steps } }] });
  const last = () => JSON.stringify(bot.ws.sent.at(-1));
  return { bot, actions, answers, say, call, last };
}

test("typing a place without choosing it is not the end of the request", async (t) => {
  const { bot, actions, answers, say, call, last } = await operator(t);
  await bot.ask("set the location to Hyderabad");
  await call("one", { action: "type", text: "Hyderabad" });
  await say("Done.");
  assert.deepEqual(answers, []);
  assert.match(last(), /matching suggestion/);
  await call("two", { action: "click", x: 500, y: 300, target: "Hyderabad" });
  await say("The location is Hyderabad.");
  assert.equal(actions.length, 2);
  assert.deepEqual(answers, ["The location is Hyderabad."]);
});

test("a request with several parts is compared with the screen once, then ends", async (t) => {
  const { bot, answers, say, call, last } = await operator(t);
  await bot.ask("open bookmyshow, set Bhimavaram and check December 28th");
  await call("one", { action: "click", x: 500, y: 300 });
  await say("BookMyShow is open.");
  assert.deepEqual(answers, []);
  assert.match(last(), /every part of the request/);
  assert.match(last(), /December 28th/);
  await say("Two theatres show it.");
  assert.deepEqual(answers, ["Two theatres show it."]);
});

test("asking whether to go on is answered once, a real question reaches the user", async (t) => {
  const { bot, answers, say, call, last } = await operator(t);
  await bot.ask("open bookmyshow and find the shows");
  await call("one", { action: "click", x: 500, y: 300 });
  await say("Would you like me to check the shows?");
  assert.match(last(), /Do not ask whether to go on/);
  await say("Which city should I use?");
  assert.deepEqual(answers, ["Which city should I use?"]);
});

test("the choices a request leaves open reach the user as a question", async (t) => {
  for (const question of [
    "There are 3 shows: 11:30 AM, 4:15 PM and 7:40 PM. Which one do you want?",
    "Would you like the 4:15 PM or the 7:40 PM show?",
  ]) {
    const { bot, answers, say, call } = await operator(t);
    await bot.ask("book tickets for the movie");
    await call("one", { action: "click", x: 500, y: 300 });
    await say(question);
    assert.deepEqual(answers, [question]);
  }
});

test("a failed click is checked against the screen before anything is called unavailable", async (t) => {
  const { bot, answers, say, call, last } = await operator(t, {
    act: async () => "No visible change near the click.",
  });
  await bot.ask("book C7, C8 and C9");
  await call("one", { action: "click", x: 669, y: 456, target: "C7" });
  await say(
    "The boxes for C7, C8, and C9 appear white. The system doesn't register a selection, which means they cannot be booked right now.",
  );
  assert.deepEqual(answers, []);
  assert.match(last(), /outlined box is usually available/);
  // It says so once. A seat that really is sold can still be reported.
  bot.turn.unconfirmed = null;
  bot.turn.raised.add("unconfirmed").add("whole").add("typed");
  await say("C7 is sold out.");
  assert.deepEqual(answers, ["C7 is sold out."]);
});

test("no tickets is an answer only after the booking page was seen", async (t) => {
  const { bot, answers, say, call, last } = await operator(t);
  await bot.ask("check tickets for movie Reality");
  // Said from a label or from memory, before anything was opened.
  await say("The movie releases tomorrow, so tickets cannot be booked.");
  assert.deepEqual(answers, []);
  assert.match(last(), /check it on the screen first/);
  await call("one", {
    action: "click",
    x: 500,
    y: 300,
    target: "Book tickets",
  });
  await say("Two theatres show it on 25 December, from 11:10 AM.");
  if (!answers.length)
    await say("Two theatres show it on 25 December, from 11:10 AM.");
  assert.deepEqual(answers, [
    "Two theatres show it on 25 December, from 11:10 AM.",
  ]);
});

test("an answer that denies nothing is not held back", async (t) => {
  for (const [asked, reply] of [
    ["what is the capital of France", "It is Paris."],
    ["check the time", "It is 9 PM."],
    ["what does sold out mean", "It means all the tickets are already booked."],
  ]) {
    const { bot, answers, say } = await operator(t);
    await bot.ask(asked);
    await say(reply);
    assert.deepEqual(answers, [reply], asked);
  }
});

test("which Chrome profile ends the turn with the question, and nothing runs after it", async (t) => {
  const question =
    "Chrome has 2 profiles. Which one do you want? 1. Home, 2. Work";
  const actions = [];
  const { bot, answers } = await operator(t, {
    act: async (steps) => {
      actions.push(steps);
      return question + "\nAsk the user.";
    },
  });
  await bot.ask("open chrome and search for cats");
  await bot.receive({
    calls: [
      {
        id: "a",
        name: "desktop",
        args: { steps: [{ action: "open", text: "chrome" }] },
      },
      {
        id: "b",
        name: "desktop",
        args: { steps: [{ action: "click", x: 5, y: 5 }] },
      },
    ],
  });
  assert.equal(actions.length, 1);
  assert.deepEqual(answers, [question]);
  assert.equal(bot.turn, null);
});

test("an unclear send ends the request instead of continuing", async (t) => {
  const { bot, answers, say, call } = await operator(t, {
    settle: () => false,
    act: async () => "No visible change near the click.",
  });
  await bot.ask("open the chat and send it");
  await call("one", { action: "click", x: 5, y: 5, effect: "send" });
  await say("Sent!");
  assert.match(answers[0], /couldn't confirm/);
});

test("the same scroll or arrow may continue after the screen changed, typing may not", async (t) => {
  const { bot, actions, call } = await operator(t);
  await bot.ask("find the show on December 28th");
  const scroll = { action: "scroll", dy: 300 };
  await call("one", scroll);
  // A provider retry that arrives at once is still a replay.
  await call("two", scroll);
  assert.equal(actions.length, 1);
  bot.turn.skipped = false;
  bot.turn.progressAt = performance.now() - 1000;
  await call("three", scroll);
  assert.equal(actions.length, 2);
  await call("four", { action: "type", text: "x" });
  bot.turn.progressAt = performance.now() - 1000;
  await call("five", { action: "type", text: "x" });
  assert.equal(actions.length, 3);
});
