const { createHash } = require("node:crypto");
const { hit, labelText } = require("./controls/map");
const { mediaName } = require("./controls/spoken");
const { named } = require("./controls/cost");

// Money, messages and deletions. An unclear result must end the task, because
// trying again could do it twice. Anything else can be looked at and corrected.
const grave = (step) =>
  ["send", "pay", "delete"].includes(step.effect) ||
  (step.action.includes("click") &&
    /^(?:send|pay|delete|publish|purchase|buy|transfer)\b/i.test(
      step.target || "",
    ));
// Per utterance only. Keep neither clipboard contents nor the user's text.
class Attempts {
  constructor() {
    this.clear();
  }
  clear() {
    this.sent = new Set();
    // Typing, running code and submitting a form may be needed again after
    // something else was done in between, such as correcting a field.
    this.recent = new Set();
    this.unknown = false;
    this.grave = false;
    this.released = 0;
  }
  claim(step) {
    if (this.unknown)
      throw Error(
        "The previous input is unconfirmed. Inspect the result without sending more input.",
      );
    const a = step.action;
    if (
      ![
        "type",
        "attach_file",
        "gmail_compose",
        "close_tab",
        "close_window",
        "save_screenshot",
        "new_tab",
        "minimize_all",
        "record",
        "console",
        "create_image",
      ].includes(a) &&
      !(
        a.includes("click") &&
        /^(?:send|pay|delete|publish|submit|purchase|buy|transfer|confirm|upload)\b/i.test(
          step.target || "",
        )
      ) &&
      !["send", "pay", "delete", "agree", "run"].includes(step.effect)
    ) {
      if (a.includes("click") || a === "press") this.recent.clear();
      return false;
    }
    const key = createHash("sha256")
      .update(
        JSON.stringify([
          a.includes("click") ? "click" : a,
          step.text || "",
          step.count || 0,
          ...(a === "save_screenshot" ? [step.x, step.y, step.w, step.h] : []),
          step.target?.toLowerCase() || "",
        ]),
      )
      .digest("hex");
    const serious = grave(step);
    const repeatable =
      !serious &&
      (a === "type" || a === "press" || a === "console" || a.includes("click"));
    if (this.sent.has(key) || this.recent.has(key)) {
      // A tab that was closed already is no mystery, only not done twice.
      if (!repeatable && a !== "close_tab" && a !== "create_image")
        this.unknown = true;
      throw Error(
        "Duplicate action blocked. Check the first result before asking again.",
      );
    }
    if (repeatable) {
      this.recent.clear();
      this.recent.add(key);
    } else this.sent.add(key);
    if (serious) this.grave = true;
    this.last = key;
    return true;
  }
  // The step that was just claimed sent nothing, so it may be tried again.
  // Twice in a request at most, so a failing step never goes round in circles.
  release() {
    if ((this.released = (this.released || 0) + 1) > 2) return false;
    this.sent.delete(this.last);
    this.recent.delete(this.last);
    return true;
  }
}
function semantic(label) {
  const pairs = {
    connect: "disconnect",
    disconnect: "connect",
    pause: "play",
    play: "pause",
    mute: "unmute",
    unmute: "mute",
    subscribe: "unsubscribe",
  };
  const name =
    mediaName(String(label)) ||
    labelText(String(label)).replace(/ button$/, "");
  return Object.hasOwn(pairs, name) ? pairs[name] : undefined;
}
function expectation(step, observation, items) {
  if (
    step.effect === "send" ||
    (step.action === "click" && named(step.target || "") === "send")
  ) {
    const button = step.action === "click" && hit(items, step.x, step.y);
    return {
      kind: "submission",
      window: items[0]?.target?.window,
      button:
        button && named(button.name) === "send"
          ? button.target.control.id
          : undefined,
      old: items.map((c) => c.target.control.id),
    };
  }
  if (step.action !== "click") return;
  const old = hit(items, step.x, step.y);
  const control = old?.target?.control;
  if (
    step.media &&
    old?.role === "button" &&
    old.target.window &&
    control?.id &&
    mediaName(old.name) === step.media &&
    semantic(step.media)
  ) {
    return {
      kind: "media",
      name: semantic(step.media),
      id: control.id,
      window: old.target.window,
      x: old.x,
      y: old.y,
    };
  }
  const selected = control?.selected;
  if (
    typeof selected === "boolean" &&
    ["switch", "checkbox", "tab", "radio"].includes(old.role)
  ) {
    const desired =
      step.desired ?? (["tab", "radio"].includes(old.role) || !selected);
    return {
      kind: "state",
      id: control.id,
      role: old.role,
      name: old.name,
      desired,
      window: old.target.window,
    };
  }
  if (step.videoTitle)
    return {
      kind: "video",
      title: step.videoTitle,
      window: old?.target.window,
    };
  // A named Connect button may retain a device name or change to a
  // bare status. A spinner, a nearby status label or a different window
  // must not confirm a click.
  const button = (name) => labelText(String(name)).replace(/ button$/, "");
  const from = button(old?.name);
  if (
    old?.role === "button" &&
    from === button(step.target) &&
    /(?:^| )connect$/.test(from) &&
    (step.goal || from !== "connect") &&
    old.target.window &&
    control?.id
  ) {
    return {
      kind: "connection",
      window: old.target.window,
      id: control.id,
      prefix: from.slice(0, -7),
      x: old.x,
      y: old.y,
    };
  }
  const label = step.goal && semantic(step.target);
  if (label)
    return {
      kind: "label",
      name: label,
      window: old?.target.window,
      x: step.x,
      y: step.y,
    };
}
// A small button may change its accessible label without a perceptible
// change in the captured image. Report just that change, never completion
// of a transaction, a known goal, or a subsequent step.
async function buttonRenamed(step, observation, guard, signal) {
  if (
    !step.ordinalOnly ||
    step.action !== "click" ||
    step.goal ||
    step.effect ||
    !step.target ||
    named(step.target) ||
    semantic(step.target) ||
    !observation.window ||
    observation.window !== guard.activeWindow()
  )
    return false;
  const old = hit((await observation.map) || [], step.x, step.y);
  if (
    old?.role !== "button" ||
    !old.target?.control?.id ||
    !old.target.window ||
    old.name !== step.target
  )
    return false;
  signal.throwIfAborted();
  const items = await guard.map();
  signal.throwIfAborted();
  if (!items?.length || observation.window !== guard.activeWindow())
    return false;
  const same = items.filter(
    (c) =>
      c.target?.window === old.target.window &&
      c.target.control?.id === old.target.control.id,
  );
  if (same.length !== 1) return false;
  const current = same[0];
  return (
    current.role === "button" &&
    !!current.name &&
    hit(items, step.x, step.y) === current &&
    labelText(current.name) !== labelText(old.name)
  );
}
function proves(goal, items) {
  if (!goal || !items?.length) return false;
  const same = items.filter(
    (c) => !goal.window || c.target?.window === goal.window,
  );
  if (goal.kind === "connection" || goal.kind === "media") {
    const candidates = same.filter(
      (c) =>
        c.role === "button" &&
        c.target.control.id === goal.id &&
        Math.abs(c.x - goal.x) < 60 &&
        Math.abs(c.y - goal.y) < 50,
    );
    if (candidates.length !== 1) return false;
    if (goal.kind === "media")
      return mediaName(candidates[0].name) === goal.name;
    const label = labelText(candidates[0].name).replace(/ button$/, "");
    return ["connected", "disconnect"].some(
      (name) => label === name || label === goal.prefix + name,
    );
  }
  if (goal.kind === "submission")
    return (
      !!goal.window &&
      same.some(
        (c) =>
          !goal.old.includes(c.target.control.id) &&
          /^(?:message sent|email sent|view sent message|view message|संदेश भेजा गया)[.!]?$/iu.test(
            c.name,
          ),
      )
    );
  if (goal.kind === "state")
    return same.some(
      (c) =>
        c.target?.control?.id === goal.id &&
        c.role === goal.role &&
        // Chrome's switch is called "On" or "Off", after its own state.
        (c.name === goal.name ||
          [c.name, goal.name].every((name) =>
            /^(?:on|off|enabled|disabled|turn (?:on|off))\b/i.test(name),
          )) &&
        c.target.control.selected === goal.desired,
    );
  if (goal.kind === "video")
    return (
      same.some(
        (c) =>
          c.role === "button" &&
          /^(?:pause|pause video)(?:\s*\(k\))?$/i.test(c.name),
      ) &&
      same.some(
        (c) =>
          c.role === "tab" &&
          c.target.control.selected === true &&
          c.name.toLowerCase().includes(goal.title),
      )
    );
  return (
    same.filter(
      (c) =>
        (mediaName(c.name) || labelText(c.name).replace(/ button$/, "")) ===
          goal.name &&
        Math.abs(c.x - goal.x) < 60 &&
        Math.abs(c.y - goal.y) < 50,
    ).length === 1
  );
}
async function verifyGoal(goal, guard, oldWindow, signal) {
  for (const ms of [0, 160, 340, 650]) {
    if (ms) await guard.delay(ms);
    signal.throwIfAborted();
    if (oldWindow && guard.activeWindow() !== oldWindow) return false;
    const items = await guard.map();
    signal.throwIfAborted();
    if (oldWindow && guard.activeWindow() !== oldWindow) return false;
    if (proves(goal, items)) return true;
  }
  return false;
}
// Mail sites often show "Message sent" as plain text, which is not listed here.
// The message window closing after Send is a result worth looking at, but it
// proves nothing by itself.
async function sendClosed(goal, guard, oldWindow, signal) {
  if (goal.kind !== "submission" || !goal.button || !goal.window) return false;
  const items = await guard.map();
  signal.throwIfAborted();
  return (
    items.length > 0 &&
    (!oldWindow || guard.activeWindow() === oldWindow) &&
    items.every(
      (c) =>
        c.target.window === goal.window && c.target.control.id !== goal.button,
    )
  );
}
class Progress {
  constructor(steps, start = 0) {
    this.steps = steps;
    this.states = steps.map((_, i) => (i < start ? "verified" : "waiting"));
  }
  mark(index, state) {
    this.states[index] = state;
    const completed = this.states.filter((s) => s === "verified").length;
    const total = this.states.length;
    const running = state === "running";
    const outcome = running
      ? "running"
      : completed === total
        ? "verified"
        : completed
          ? "partial"
          : state;
    return {
      index: index + 1,
      total,
      completed,
      running,
      stopped: !running && completed < total,
      outcome,
      states: [...this.states],
    };
  }
}
module.exports = {
  Attempts,
  Progress,
  expectation,
  semantic,
  proves,
  verifyGoal,
  sendClosed,
  buttonRenamed,
};
