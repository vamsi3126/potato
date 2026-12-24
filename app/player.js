// Videos on a page. A click on the picture pauses most players, and their
// buttons often have no name, so Potato asks Windows whether the video plays
// and never guesses it from the screen.
const path = require("node:path");

const sites =
  /\b(?:JioHotstar|Hotstar|YouTube|Netflix|Prime Video|Twitch|SonyLIV|Sony LIV|ZEE5|Disney\+|Vimeo|Dailymotion|Hulu|Crunchyroll|MX Player|JioCinema|FanCode|Aha|Sun NXT)\b/i;
// JioHotstar's live matches say "Live video streaming" and not the site's name.
const streams =
  /\b(?:live (?:video )?stream(?:ing)?|video streaming|highlights video|watch (?:live|online)|full (?:movie|episode|match))\b/i;
// A browser window that shows a page of a video site.
const videoPage = (title) => {
  const page = String(title || "").replace(
    / [-–—] (?:Google Chrome|Microsoft\W+Edge|Brave|Mozilla Firefox)$/i,
    "",
  );
  return sites.test(page) || streams.test(page);
};
// How each browser signs its sound in Windows.
const appIds = {
  chrome: "^chrome",
  edge: "^msedge",
  brave: "^brave",
  firefox: "^(firefox|308046B0AF4A39CB)",
};
const asksPause = (text) =>
  /\b(?:pause|stop|hold|roko|rok ?do)\b|रोक/iu.test(String(text || "")) &&
  !/\b(?:don['’]?t|do not|never|without|not)\b.{0,20}\b(?:pause|stop|pausing|stopping)/i.test(
    String(text || ""),
  );
const thing =
  "(?:the |this |my |current |live )*(?:video|match|stream|movie|film|show|episode|player|game|youtube|hotstar|jiohotstar)";
const start =
  /^(?:(?:can|could|will|would) you |please |just |now |potato |ok |okay |and )+/;
// "Switch the video to full screen", "pause the match".
function videoRequest(input) {
  if (typeof input !== "string" || input.length > 90) return;
  const text = input
    .toLowerCase()
    .replace(/[.!?,।]+/gu, " ")
    .replace(/full-?screen/g, "full screen")
    .replace(/\s+/gu, " ")
    .trim()
    .replace(start, "")
    .replace(/(?: (?:please|now|again|for me|karo|kar ?do|kar ?de))+$/, "");
  const is = (pattern) => RegExp("^(?:" + pattern + ")$").test(text);
  const verb = "(?:switch|make|put|turn|change|set|open|show|play|watch|take)";
  if (
    is(
      `(?:exit|leave|close|stop|get out of|come out of|turn off|remove) (?:the )?full screen(?: mode)?(?: (?:of|for|in) ${thing})?|${verb} ${thing} (?:back )?to (?:the )?normal(?: size| screen)?`,
    )
  )
    return { kind: "browser_control", op: "window" };
  if (
    is(
      `${verb} (?:${thing}|it)(?: in| to| into| on| as)?(?: a| the)? full screen(?: mode)?|(?:switch|go|change)(?: in| to| into)? (?:the )?full screen(?: mode)?|${thing}(?: ko)?(?: in)? full screen(?: mode)?|full screen ${thing}`,
    )
  )
    return { kind: "browser_control", op: "fullscreen" };
  const asked = RegExp(`^(pause|resume|unpause) ${thing}$`).exec(text);
  if (asked)
    return {
      kind: "browser_control",
      op: asked[1] === "pause" ? "pause" : "play",
    };
}
const noun =
  "\\b(?:video|stream|match|movie|film|show|episode|song|playback|it)\\b";
const deny = "(?:\\b(?:not|never|no longer)\\b|n['’]t\\b)";
const claims = {
  // Longest first: a denial turns the meaning around.
  playing: RegExp(
    `${deny}[^.!?]{0,25}\\b(?:paus|stopp)|${noun}[^.!?]{0,30}\\b(?:playing|running|resumed)\\b`,
    "i",
  ),
  paused:
    /\b(?:is|was|been|have|has|i|now|video|stream|match)\b[^.!?]{0,20}\bpaused\b/i,
  denied: RegExp(`${deny}[^.!?]{0,25}\\b(?:playing|running|paus|stopp)`, "i"),
  full: /\bfull[- ]?screen\b/i,
  notFull: RegExp(
    `(?:${deny}|\\b(?:exit|exited|left|leave|couldn|unable|cannot|try|trying|want|would|need|failed)\\b)[^.!?]{0,45}\\bfull[- ]?screen`,
    "i",
  ),
};
const aboutVideo = (reply) =>
  /paus|playing|running|resumed|full[- ]?screen/i.test(String(reply || ""));
// What an answer says wrongly about the video, or "".
function wrongAboutVideo(reply, state) {
  if (!state) return "";
  const text = String(reply || "");
  const wrong = [];
  const saysPlaying =
    claims.playing.test(text) &&
    !RegExp(`${deny}[^.!?]{0,25}\\b(?:playing|running)`, "i").test(text);
  if (state.playing === false && saysPlaying)
    wrong.push(
      "The video is paused right now, so do not say that it is playing or that nothing paused it. A click of yours may have paused it. Start it again with one press of space unless the user wants it paused, then say what happened.",
    );
  if (
    state.playing === true &&
    claims.paused.test(text) &&
    !saysPlaying &&
    !claims.denied.test(text)
  )
    wrong.push("The video is playing right now, it is not paused.");
  if (claims.full.test(text)) {
    const not = claims.notFull.test(text);
    if (!state.full && !not)
      wrong.push(
        "The video is not in full screen: the browser's tabs and the taskbar are still there. Press f once now, without clicking on the picture, and look again.",
      );
    if (state.full && not) wrong.push("The video is in full screen right now.");
  }
  return wrong.join(" ");
}
const describe = (state) =>
  state
    ? "The video on this page is " +
      (state.playing === undefined
        ? ""
        : (state.playing ? "playing" : "paused") + " and ") +
      (state.full ? "in full screen." : "not in full screen.")
    : "";

// Talks to one hidden helper, which ends after a while without questions.
class Player {
  constructor({
    spawn = require("node:child_process").spawn,
    idle = 180000,
    limit = 3500,
  } = {}) {
    Object.assign(this, { spawn, idle, limit });
    this.queue = Promise.resolve();
  }
  prepare() {
    clearTimeout(this.timer);
    if (!this.child) {
      const { SystemRoot = "C:\\Windows", TEMP, TMP } = process.env;
      const child = (this.child = this.spawn(
        path.join(SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
        [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          // PowerShell can't read scripts inside the app archive.
          path
            .join(__dirname, "player.ps1")
            .replace("app.asar" + path.sep, "app.asar.unpacked" + path.sep),
        ],
        {
          env: { SystemRoot, TEMP, TMP },
          windowsHide: true,
          stdio: ["pipe", "pipe", "ignore"],
        },
      ));
      const failed = () => this.child === child && this.stop();
      child.on("error", failed).on("exit", failed);
      child.stdin.on("error", failed);
      require("node:readline")
        .createInterface({ input: child.stdout })
        .on("line", (line) => {
          if (this.child !== child) return;
          let reply;
          try {
            reply = JSON.parse(line);
          } catch {}
          this.answer?.(reply);
        });
    }
    this.timer = setTimeout(() => this.stop(), this.idle);
    this.timer.unref?.();
  }
  // Whether that browser plays something. Undefined when it can't be known.
  ask(browser, op = "state") {
    const app = appIds[browser];
    if (!app) return Promise.resolve(undefined);
    const next = this.queue.then(
      () =>
        new Promise((resolve) => {
          const done = (reply) => {
            clearTimeout(timeout);
            this.answer = null;
            const states = reply?.states || [];
            resolve(
              states.includes("Playing")
                ? true
                : states.includes("Paused")
                  ? false
                  : undefined,
            );
          };
          const timeout = setTimeout(() => this.stop(), this.limit);
          this.answer = done;
          try {
            this.prepare();
            this.child.stdin.write(JSON.stringify({ app, op }) + "\n");
          } catch {
            this.stop();
          }
        }),
    );
    this.queue = next.catch(() => {});
    return next;
  }
  stop() {
    clearTimeout(this.timer);
    const { child, answer } = this;
    this.child = null;
    answer?.();
    child?.kill();
  }
}
module.exports = {
  Player,
  videoPage,
  videoRequest,
  asksPause,
  aboutVideo,
  wrongAboutVideo,
  describe,
};
