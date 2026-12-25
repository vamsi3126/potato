const { setTimeout: wait } = require("node:timers/promises");
const {
  controlMap,
  hints,
  hit,
  pointTarget,
  findLabel,
  aim,
  nameScore,
} = require("./map");
const { cost, needsHand, named } = require("./cost");
const {
  expectation,
  verifyGoal,
  sendClosed,
  buttonRenamed,
} = require("../evidence");
const renamed = "Clicked once. The button label changed.";

const uncertain =
  "No visible change. Inspect the next image. Do not repeat this input or assume it worked.";
const uncertainClick =
  "No visible change near the click. Inspect the new image for effects elsewhere. Do not repeat the click or assume it worked.";
const changed =
  "The screen changed. Check the result in the new image before continuing.";
const closedSend =
  "The screen changed. The message closed after Send was clicked once. Look for a sent confirmation in the new image and tell the user what it shows. Never click Send again.";
const focusedField =
  "The text box was clicked. Type into it now if it is the right one.";
// Seat maps are one drawing. Windows sees no controls in them, only the
// picture tells what is chosen. "C7", "Seat C7" and "Row C seat 7" are seats.
const isSeat = (name) =>
  /^(?:seat\s*)?[a-z]{1,2}\s?-?\d{1,3}$|^(?:row\s*[a-z]{1,2}[,\s]*)?seat\s*(?:no\.?|number)?\s*[a-z]{0,2}-?\d{1,3}$/i.test(
    String(name || "").trim(),
  );
const seatChanged =
  " One click can choose all the seats together when a number of tickets is set. Look at which seats are filled now. Never click a filled seat: that removes it or clears them all. If the filled seats are the ones the user wants, go on. If other seats are filled, click only the first seat the user wants.";
const seatMissed =
  " This does not mean the seat is unavailable. The click can land in the gap between two seats. Compare the seat with the legend. If it looks available, click the middle of it once more.";
// The same words on every slide of a banner. Only the picture says which one.
const anySlide =
  /^(?:watch(?: now| live| free)?|play(?: now)?|trailer|book(?: now| tickets)?|buy(?: now| tickets)?|shop now|view(?: details| more)?|know more|learn more|explore(?: now)?|details|subscribe(?: to watch)?)$/i;
const missedClick = "Nothing was clicked: the screen changed before the click.";
const safeKey =
  /^(?:tab|shift\+tab|escape|left|right|up|down|home|end|pageup|pagedown|primary\+[lfta=\-1-9]|ctrl\+(?:shift\+)?tab)$/i;

// A model cannot grant itself permission with a "confirmed" flag or a reply.
// Unknown targets get the same review as explicitly sensitive ones.
function centerButton(step, item) {
  return (
    step.action === "click" &&
    item?.role === "button" &&
    Math.abs(step.x - item.x) <= 1 &&
    Math.abs(step.y - item.y) <= 1
  );
}
function needsReview(step) {
  // A control's name comes from the active app and cannot establish intent.
  if (step.action.includes("click")) return true;
  if (step.action === "press")
    return step.effect === "send" || !safeKey.test(step.text);
  return [
    "record",
    "copy_region",
    "drag",
    "type",
    "close_window",
    "close_tab",
    "save_screenshot",
  ].includes(step.action);
}
const mutates = (s) =>
  s.action.includes("click") ||
  [
    "type",
    "press",
    "scroll",
    "drag",
    "open",
    "focus",
    "close_tab",
    "gmail_compose",
    "attach_file",
    ...require("../window-control").operations,
  ].includes(s.action);
function signature({ action, x, y, to_x, to_y, dy, text }, item) {
  if (action === "drag") return JSON.stringify([action, x, y, to_x, to_y]);
  if (action.includes("click")) {
    if (!item) {
      return Number.isFinite(x) && Number.isFinite(y)
        ? { action, x, y }
        : JSON.stringify([action]);
    }
    return JSON.stringify([action, item.target.window, item.target.control.id]);
  }
  if (action === "scroll") return JSON.stringify([action, dy]);
  return JSON.stringify([action, text]);
}
function repeats(attempt, retry) {
  if (!retry || typeof retry !== "object" || typeof attempt !== "object")
    return attempt === retry;
  return (
    attempt.action === retry.action &&
    Math.abs(attempt.x - retry.x) < 5 &&
    Math.abs(attempt.y - retry.y) < 5
  );
}
// Within a fifth of the screen of the point the model chose.
const nearby = (item, step) =>
  Number.isFinite(step.x) &&
  Number.isFinite(step.y) &&
  Math.abs(item.x - step.x) <= 200 &&
  Math.abs(item.y - step.y) <= 200;
const changedMessage = "Paused · The target changed. Ask again.";
// The screen moved on before input was sent. Nothing was clicked or typed,
// so the caller can look again instead of stopping the person.
class Changed extends Error {
  constructor(message = changedMessage) {
    super(message);
    this.changed = true;
  }
}
// `reviewed`: the person had approved this exact step. That always stops.
const stale = (reviewed = false) => {
  throw Object.assign(new Changed(), { reviewed });
};
// Nothing was sent. In hands-free mode the model hears `recover` and looks
// again, instead of the person getting a pause they would have to click.
const halt = (message, recover) => Object.assign(Error(message), { recover });

class Guard {
  constructor({
    access,
    bounds,
    read,
    approve,
    patchMatches,
    showLabel,
    readText,
    delay = wait,
    reviewMode = () => "all",
    front = () => null,
    activeWindow = () => null,
  }) {
    Object.assign(this, {
      access,
      bounds,
      read,
      approve,
      patchMatches,
      showLabel,
      readText,
      delay,
      reviewMode,
      front,
      activeWindow,
    });
    this.reset();
  }
  asks(step, item, kind) {
    const mode = this.reviewMode();
    // Hands-free: the person already allowed everything they ask for,
    // sends included. Nothing waits for a click on Allow.
    if (mode === "never") return false;
    if (kind === "send" || step.effect === "send") return true;
    // A numbered selection is chosen locally from a badge, so it always gets
    // the preview and one-time approval promised in SECURITY.md.
    if (item?.number != null) return true;
    // Ask when a mistake would pay, send, delete, move or record something.
    if (mode === "matters") return !!kind;
    if (mode === "clicks")
      return step.action.includes("click") || step.action === "close_tab";
    return true;
  }
  reset(keepAccess = false) {
    this.controller?.abort();
    this.controller = new AbortController();
    // A numbered selection spans two commands and needs the original AX references.
    if (!keepAccess) this.access.close();
    this.observation = this.retry = this.cached = this.attempt = null;
    this.unverified = false;
    this.unverifiedClick = false;
    this.moving = null;
    this.textSeen = null;
    this.seats = null;
    this.slide = null;
    // Words typed for one request must never appear in a question about another.
    this.typed = null;
    this.typedBefore = false;
  }
  get signal() {
    return this.controller.signal;
  }
  // Remember what Potato typed and in which window, so “Send” can show the
  // exact words. A window that can't be identified leaves them out. So does
  // typing twice, because the last words may be only part of the message.
  wrote(text) {
    const app = this.front();
    const again = this.typedBefore;
    this.typedBefore = true;
    this.typed = null;
    if (!app || again) return;
    if (!this.observation?.map) this.map().catch(() => {});
    this.typed = {
      app: app.id,
      window: this.looked,
      text,
      at: performance.now(),
    };
  }
  // Look again right before the question. The person may have moved to another
  // window of the same app since the last screen was read.
  async written(app, item) {
    const last = this.typed;
    if (!last || !app || last.app !== app.id) return "";
    if (performance.now() - last.at >= 3e5) return "";
    return (await this.inWindow(await last.window, item)) ? last.text : "";
  }
  async inWindow(window, item) {
    if (!window) return false;
    if (item)
      return (
        item.target.window === window &&
        !!(await this.access.run("matches", item.target))
      );
    await this.map();
    return (await this.looked) === window;
  }
  map() {
    const bounds = this.bounds();
    const snapshot = bounds
      ? this.access.run(
          "snapshot",
          this.thorough ? { longer: true } : undefined,
        )
      : Promise.resolve(null);
    this.looked = snapshot.then(
      (s) => s?.window || "",
      () => "",
    );
    return snapshot.then((s) => (bounds ? controlMap(s, bounds) : []));
  }
  // Bind the review to the exact control shown, even when several have
  // the same name. Never replace it with a new snapshot at this position.
  async select(item) {
    const { signal } = this;
    if (!(await this.access.run("matches", item.target))) stale();
    signal.throwIfAborted();
    const frame = await this.read();
    signal.throwIfAborted();
    if (!frame || hit([item], item.x, item.y) !== item) stale();
    this.observation = { frame, map: [item], window: this.activeWindow() };
  }
  async point(text, language) {
    const target = pointTarget(text, language);
    if (!target) return false;
    const { signal } = this;
    const item = findLabel(await this.map(), target);
    if (
      !item ||
      signal.aborted ||
      !(await this.access.run("matches", item.target)) ||
      signal.aborted
    )
      return false;
    this.showLabel({
      action: "label",
      text: target.label,
      x: item.x,
      y: item.y,
    });
    return true;
  }
  // A move may reveal a tooltip or change a hover style, but must never
  // activate a button. Keep the exact selection for the final hit test.
  async bindHover(step) {
    const { observation, signal } = this;
    if (
      !observation?.frame ||
      (observation.window && this.activeWindow() !== observation.window)
    )
      stale();
    const items = await observation.map;
    signal.throwIfAborted();
    const item = hit(items || [], step.x, step.y);
    if (observation !== this.observation || (step.visualOnly ? !!item : !item))
      stale();
    return { frame: observation.frame, target: item?.target, reviewed: false };
  }
  // Start a read only for a command, never for idle live video. Without
  // permission to share labels, model inference starts without waiting for it.
  async observe(frame, share = false) {
    if (!frame) {
      this.observation = null;
      this.access.close();
      return "";
    }
    const current = (this.observation = {
      frame,
      window: this.activeWindow(),
      map: this.map(),
    });
    if (!share) return "";
    const controls = await current.map;
    return this.observation === current ? hints(controls) : "";
  }
  // Put a model's click on the control it named, or on the middle of the
  // control it already hit. Uses the same local accessibility read as the
  // review, so nothing more leaves the computer.
  async aim(step) {
    const { signal, observation } = this;
    // The full name of what the click will land on, when it is known.
    this.aimed = "";
    if (observation?.window && this.activeWindow() !== observation.window)
      stale();
    if (step.action.includes("click") && step.target && step.x == null) {
      let items = await (observation?.map || this.map());
      signal.throwIfAborted();
      // Retry an empty read during navigation, never a conflicting match.
      if (
        !items.length &&
        observation?.window &&
        this.activeWindow() === observation.window
      ) {
        await this.delay(125);
        signal.throwIfAborted();
        if (this.activeWindow() !== observation.window) stale();
        items = await this.map();
        signal.throwIfAborted();
      }
      if (observation?.window && this.activeWindow() !== observation.window)
        stale();
      const item = findLabel(items, { label: step.target });
      if (!item)
        throw new Changed(
          "No unique control with that name. Check the screen.",
        );
      await this.select(item);
      return { ...step, x: item.x, y: item.y };
    }
    if (
      !observation ||
      !step.action.includes("click") ||
      !Number.isFinite(step.x) ||
      !Number.isFinite(step.y)
    )
      return step;
    const bounds = this.bounds();
    if (!bounds) return step;
    let items;
    try {
      items = await (observation.map ??= this.map());
    } catch {
      return step;
    }
    signal.throwIfAborted();
    this.textSeen = null;
    let found = aim(items, step, bounds);
    // A heavy page is only read in part. Look again around this point.
    if (step.target && !found?.named) {
      const close = await this.around(step, bounds);
      signal.throwIfAborted();
      if (observation.window && this.activeWindow() !== observation.window)
        stale();
      if (close.length) {
        const known = new Set(close.map((c) => c.target.control.id));
        items = [
          ...close,
          ...items.filter((c) => !known.has(c.target.control.id)),
        ];
        found = aim(items, step, bounds);
        // Buttons behind a popup can still be listed. The click point belongs
        // to the named one, and Windows confirms that again before the click.
        if (found?.named)
          items = items.filter(
            (c) => c === found.item || !hit([c], found.x, found.y),
          );
        observation.map = Promise.resolve(items);
      }
    }
    if (this.reviewMode() === "never" && step.target && !found?.named) {
      const exact = items.filter(
        (item) => nameScore(item.name, step.target) === 3,
      );
      // Often the words on screen are not the accessible name: "first profile"
      // is "Open Alex's profile". Trust the point the model saw, unless the
      // name belongs to another control or this one would do something serious.
      if (
        found
          ? exact.some((item) => nearby(item, step)) || named(found.item.name)
          : exact.some((item) => nearby(item, step))
      )
        throw new Changed("The named control is not at this position.");
      return found ? step : this.aimText(step, items);
    }
    if (!found) return step.target ? this.aimText(step, items) : step;
    this.aimed = found.item.name;
    return { ...step, x: found.x, y: found.y };
  }
  async around(step, bounds) {
    const snapshot = await this.access
      .run("near", {
        point: {
          x: Math.round(bounds.x + (step.x * bounds.width) / 1000),
          y: Math.round(bounds.y + (step.y * bounds.height) / 1000),
        },
        reach: Math.round(0.2 * Math.max(bounds.width, bounds.height)),
      })
      .catch(() => null);
    return snapshot ? controlMap(snapshot, bounds) : [];
  }
  // Some pages draw buttons that Windows cannot name. Then find the words
  // themselves in the picture around the point the model chose.
  async aimText(step, items) {
    const { signal, observation } = this;
    const spot = await this.readText?.(step, signal).catch(() => null);
    signal.throwIfAborted();
    if (observation.window && this.activeWindow() !== observation.window)
      stale();
    // A control that does have a name, and another one, is not meant.
    if (!spot || hit(items, spot.x, spot.y)) return step;
    // Just read there, so a picture playing beside the words is no change.
    this.textSeen = spot;
    return { ...step, x: spot.x, y: spot.y };
  }
  // Only for an unsent click. A new position must be independently identified
  // in the same window. A matching screenshot patch alone is insufficient.
  async refind(step, check) {
    const { signal, observation } = this;
    if (observation?.window && this.activeWindow() !== observation.window)
      return null;
    this.cached = null;
    const previous = await observation?.map;
    signal.throwIfAborted();
    const old = previous && hit(previous, step.x, step.y);
    const window = old?.target.window || previous?.[0]?.target.window;
    if (!window || old?.number != null) return null;
    const sameName = old && (!step.target || nameScore(old.name, step.target));
    const label = sameName ? old.name : step.target;
    if (!label) return null;
    await check();
    let frame, items;
    // A busy app sometimes exposes an empty tree while drawing. Retry only
    // the read. A conflicting, ambiguous or changed identity is final.
    for (const ms of [110, 165]) {
      await this.delay(ms);
      signal.throwIfAborted();
      await check();
      if (observation.window && this.activeWindow() !== observation.window)
        return null;
      frame = await this.read();
      signal.throwIfAborted();
      if (!frame) return null;
      items = await this.map();
      signal.throwIfAborted();
      const bounds = this.bounds();
      if (bounds && items.length && !findLabel(items, { label })) {
        const close = await this.around(step, bounds);
        signal.throwIfAborted();
        // Only the popup's own control, not one that is listed behind it.
        const item = findLabel(close, { label });
        if (item)
          items = [item, ...items.filter((c) => !hit([c], item.x, item.y))];
      }
      await check();
      if (items.length || (await this.looked)) break;
    }
    // Several cards can have a switch with this name. Only the same one counts.
    const item =
      (sameName &&
        old.near &&
        items.find(
          (c) =>
            c.target.control.id === old.target.control.id &&
            c.name === old.name,
        )) ||
      findLabel(items, { label });
    if (
      !item ||
      item.target.window !== window ||
      // The same words can also name a toolbar button or a tab far away.
      (!sameName && !nearby(item, step)) ||
      (sameName && item.role !== old.role) ||
      (step.desired != null &&
        (!sameName ||
          item.target.control.selected !== !step.desired ||
          item.target.control.id !== old.target.control.id)) ||
      ((!step.target || step.ordinalOnly) &&
        item.target.control.id !== old.target.control.id) ||
      hit(items, item.x, item.y) !== item ||
      observation !== this.observation ||
      (observation.window && this.activeWindow() !== observation.window)
    )
      return null;
    this.observation = { frame, map: items, window: observation.window };
    return { ...step, x: item.x, y: item.y };
  }
  takeFrame() {
    const cached = this.cached;
    this.cached = null;
    return cached && performance.now() - cached.at < 180 ? cached.frame : null;
  }
  async before(
    step,
    check,
    { requireReview = false, usePointer = false, claim } = {},
  ) {
    const { signal, observation } = this;
    this.cached = null;
    signal.throwIfAborted();
    if (this.unverified && !observation?.map && mutates(step))
      throw halt(
        "Paused · Waiting for a new screen.",
        "Nothing was sent: the last input was not checked yet. Look at the new screenshot first.",
      );
    const click = step.action.includes("click");
    if (
      click &&
      observation?.window &&
      this.activeWindow() !== observation.window
    )
      stale();
    const item =
      click && step.x != null && observation
        ? hit(await (observation.map ??= this.map()), step.x, step.y)
        : null;
    signal.throwIfAborted();
    // A banner behind a popup or the frame of a search box also covers a row
    // of suggestions. Such a control only has this point, not the name the
    // model saw, so it must not be the only proof of what is there.
    const loose =
      !!item &&
      !!step.target &&
      this.reviewMode() === "never" &&
      !nameScore(item.name, step.target);
    if (mutates(step)) {
      this.attempt = signature(step, item);
      if (repeats(this.attempt, this.retry))
        throw halt(
          "Paused · That action had no visible effect.",
          "Nothing was sent: this exact input was already tried and nothing changed. Do not repeat it. Look at the new screenshot and try another way: the correct element, a slightly different point inside it, double_click, the keyboard, or scrolling.",
        );
    }
    const review = needsReview(step, item);
    if (!click && !review) return {};
    await check();
    const frame = observation?.frame ?? (await this.read());
    signal.throwIfAborted();
    if (!frame) stale();
    if (!observation && !this.observation)
      this.observation = { frame, map: null, window: this.activeWindow() };
    // A saved sequence can outlive the connection for which someone
    // reduced model prompts. Always review its sensitive steps.
    const app = review ? this.front() : null;
    const kind = review ? cost(step, { item, app }) : null;
    let reviewed = false;
    if (review && (requireReview || this.asks(step, item, kind))) {
      reviewed = true;
      const typed = this.typed;
      const words = await this.written(app, item);
      signal.throwIfAborted();
      const proposal = {
        step,
        item,
        frame,
        signal,
        kind,
        app,
        words,
        hand: needsHand(step, kind, item),
      };
      if (!(await this.approve(proposal))) throw Error("Action cancelled");
      signal.throwIfAborted();
      await this.delay(85);
      signal.throwIfAborted();
      await check(true);
      // The question was about this app. Never answer it in another one.
      if (app && this.front()?.id !== app.id) stale(true);
      // It also quoted words from one window, so the key must go to that one.
      if (words && !(await this.inWindow(await typed.window, item)))
        stale(true);
      signal.throwIfAborted();
    }
    // Windows binds Close to a specific native window and rechecks its
    // handle before posting SC_CLOSE. A moving page is still that window.
    if (
      step.action === "close_tab" ||
      (step.action === "close_window" && process.platform === "win32")
    )
      return { reviewed };
    // A target must still look as it did in the proposal after confirmation.
    // This also protects unlabelled controls and apps with no accessibility API.
    // Keys go to the focused control, whatever moves elsewhere on the page. The
    // dispatcher checks the window and that control again before each key, so a
    // banner or a list of suggestions must not hold back an unreviewed key.
    const keys =
      ["type", "press"].includes(step.action) &&
      !reviewed &&
      !!observation?.window &&
      this.activeWindow() === observation.window;
    if (!keys) {
      const now = await this.read();
      signal.throwIfAborted();
      if (click && !reviewed) this.keepSeat(step, item, now);
      const still = this.looksSame(frame, now, step, item, reviewed);
      // The banner turned to another film since the model looked. Let it look
      // once more: a video playing behind the button changes the picture too.
      if (
        click &&
        item &&
        !still &&
        !reviewed &&
        this.reviewMode() === "never" &&
        anySlide.test(item.name)
      ) {
        const key = item.name + "@" + item.x + "," + item.y;
        if (this.slide !== key) {
          this.slide = key;
          throw Object.assign(new Changed(), { moving: true });
        }
      }
      if (!still) {
        // A live page, such as a video site, keeps moving around its buttons.
        // The exact control is checked at the final cursor position.
        if (
          click &&
          usePointer &&
          item &&
          !reviewed &&
          this.reviewMode() === "never"
        )
          return {
            frame: loose ? frame : now,
            target: item.target,
            reviewed,
            loose,
          };
        // What the person approved must be what is clicked. Otherwise the
        // page simply moved on since the model looked: find the control it
        // named on the current screen instead of giving up.
        // The hands-free dispatcher can retry both here and after the
        // cursor travels. Use the same window-bound lookup at both points.
        if (reviewed || !click || this.reviewMode() === "never")
          stale(reviewed);
        const again = await this.relook(step, now, check);
        if (!again) stale();
        return again;
      }
    }
    await check();
    if (!item) return { frame, reviewed };
    if (!usePointer && centerButton(step, item)) {
      // Native activation can await a slow app. Preserve takeover while it runs.
      let paused;
      const poll = setInterval(
        () =>
          Promise.resolve()
            .then(() => check())
            .catch((error) => {
              if (!signal.aborted && !paused) {
                paused = error;
                this.access.close();
              }
            }),
        35,
      );
      let ok;
      try {
        claim?.(item);
        ok = await this.access.run("press", { ...item.target, check });
      } finally {
        clearInterval(poll);
      }
      if (paused) throw paused;
      signal.throwIfAborted();
      // A timed-out activation may have succeeded. Never send a second click.
      if (!ok) {
        this.uncertainClick();
        throw halt(
          "Paused · Couldn’t confirm this button. No second click was sent.",
          "The button press could not be confirmed. Do not repeat it. Inspect the new screenshot before continuing.",
        );
      }
      return { pressed: true };
    }
    return { frame, target: item.target, reviewed, loose };
  }
  // Look at the current screen again and find the control the model named.
  // Only a named, unambiguous match close to the model's point counts, and
  // never one that would need the person's approval.
  async relook(step, frame, check) {
    const { signal } = this;
    if (!step.target || !Number.isFinite(step.x) || !Number.isFinite(step.y))
      return null;
    const bounds = this.bounds();
    if (!bounds) return null;
    let items;
    try {
      items = await this.map();
    } catch {
      return null;
    }
    signal.throwIfAborted();
    const found = aim(items, step, bounds);
    if (!found?.named) return null;
    const next = { ...step, x: found.x, y: found.y };
    if (
      needsReview(next) &&
      this.asks(
        next,
        found.item,
        cost(next, { item: found.item, app: this.front() }),
      )
    )
      return null;
    this.observation = {
      frame,
      map: Promise.resolve(items),
      window: this.activeWindow(),
    };
    this.attempt = signature(next, found.item);
    await check();
    signal.throwIfAborted();
    return { frame, target: found.item.target, step: next };
  }
  async recheck(
    { target, frame, reviewed = false, loose = false },
    step,
    point,
  ) {
    const { signal } = this;
    const window = this.observation?.window;
    if (window && this.activeWindow() !== window) stale(reviewed);
    if (target) {
      const verified = await this.access.run(
        "matches",
        point ? { ...target, point } : target,
      );
      signal.throwIfAborted();
      if (window && this.activeWindow() !== window) stale(reviewed);
      // A slow or flaky accessibility read is not proof of change. Accept
      // an unreviewed click only if the picture there still matches. An
      // approved target must be confirmed exactly.
      if (!verified) {
        if (reviewed) stale(true);
        // Hands-free, the caller finds the control again and tries once more.
        if (this.reviewMode() === "never" && !loose) stale();
        const now = await this.read();
        signal.throwIfAborted();
        if (window && this.activeWindow() !== window) stale();
        if (
          loose
            ? !this.looksSame(frame, now, step, null, false)
            : !this.patchMatches(frame, now, step)
        )
          stale();
        return;
      }
      // Windows verified the same control at the actual click point. Hover
      // effects from our own cursor can change its pixels without moving it.
      if (point) return;
    }
    signal.throwIfAborted();
    const now = await this.read();
    signal.throwIfAborted();
    if (
      (window && this.activeWindow() !== window) ||
      !this.looksSame(frame, now, step, target, reviewed)
    )
      stale(reviewed);
  }
  // The first of three seats chose all three. The model planned to click the
  // second one too, which would clear them. Tell it once per seat instead;
  // a second click on the same seat is meant to remove it.
  keepSeat(step, item, now) {
    const { seats } = this;
    if (
      !seats ||
      !["never", "matters"].includes(this.reviewMode()) ||
      seats.window !== this.activeWindow() ||
      !isSeat(step.target) ||
      typeof item?.target.control.selected === "boolean"
    )
      return;
    const name = step.target.trim().toLowerCase();
    if (
      seats.told.has(name) ||
      this.patchMatches(seats.frame, now, step, "box")
    )
      return;
    seats.told.add(name);
    throw halt(
      "Paused · That seat is already chosen.",
      "Nothing was clicked: " +
        step.target.trim().slice(0, 40) +
        " already changed after your last click." +
        seatChanged,
    );
  }
  // Some apps show pictures that never stand still and offer no named
  // controls. When the person allowed everything and the model looked again
  // and chose the same place in the same window, that place is what it means.
  looksSame(frame, now, step, target, reviewed) {
    if (this.patchMatches(frame, now, step)) return true;
    if (
      !reviewed &&
      !target &&
      this.reviewMode() === "never" &&
      step.action.includes("click") &&
      this.textSeen?.x === step.x &&
      this.textSeen.y === step.y
    )
      return true;
    if (
      target ||
      reviewed ||
      !frame ||
      !now ||
      !step.action.includes("click") ||
      this.reviewMode() !== "never"
    )
      return false;
    // A banner moving beside a row of suggestions doesn't change that row.
    if (this.patchMatches(frame, now, step, true)) return true;
    const window = this.activeWindow();
    const last = this.moving;
    if (
      last &&
      window &&
      last.window === window &&
      last.action === step.action &&
      last.look !== this.observation &&
      Math.abs(last.x - step.x) <= 12 &&
      Math.abs(last.y - step.y) <= 12
    )
      return true;
    this.moving = {
      window,
      action: step.action,
      x: step.x,
      y: step.y,
      look: this.observation,
    };
    return false;
  }
  uncertainClick() {
    this.unverified = this.unverifiedClick = true;
    this.retry = this.attempt;
    this.observation = this.cached = null;
  }
  async after(step, more) {
    if (!mutates(step)) return "";
    // Any other input can send the words or open another conversation.
    if (!["type", "scroll"].includes(step.action)) this.typed = null;
    const { signal, observation } = this;
    if (!observation) return "";
    const next = async () => {
      signal.throwIfAborted();
      const frame = await this.read();
      signal.throwIfAborted();
      if (!frame) throw Error("No current screen. Paused.");
      return frame;
    };
    const local =
      step.action.includes("click") &&
      Number.isFinite(step.x) &&
      Number.isFinite(step.y);
    const unchanged = (frame) =>
      frame === observation.frame ||
      (local && this.patchMatches(observation.frame, frame, step));
    // Hands-free there is nobody to check a slow page, so wait for it here.
    const patient = this.reviewMode() === "never";
    const enter = step.action === "press" && /(?:^|\+)enter$/.test(step.text);
    const role =
      patient && local
        ? hit((await observation.map) || [], step.x, step.y)?.role
        : undefined;
    let frame = await next();
    let same = unchanged(frame);
    // A slow dialog should not cause the next step to land on the old UI.
    // Poll for visual feedback only, without resending input.
    for (const ms of patient && (local || enter) && role !== "field"
      ? [120, 180, 260, 400, 600, 800]
      : more && (local || step.action === "open")
        ? [120, 180, 260]
        : [120]) {
      if (!same) break;
      // If only unrelated areas are moving, a full-screen refresh is already
      // available to the model. Don't keep waiting on a ticking clock.
      if (!patient && ms > 120 && frame !== observation.frame) break;
      await this.delay(ms);
      frame = await next();
      same = unchanged(frame);
    }
    // A followed link or a submitted search first shows a half-drawn page.
    if (patient && !same && (enter || role === "link"))
      for (let i = 0; i < 3; i++) {
        await this.delay(200);
        const later = await next();
        if (later === frame) break;
        frame = later;
      }
    // A box that already had the caret looks the same after a click.
    const focused = same && role === "field" && step.action === "click";
    if (focused) same = false;
    const goal =
      (local || step.effect === "send") &&
      expectation(step, observation, (await observation.map) || []);
    let labelChanged = false;
    let closed = false;
    if (goal) {
      same = !(await verifyGoal(goal, this, observation.window, signal));
      if (same) {
        closed = await sendClosed(goal, this, observation.window, signal);
        same = !closed;
      }
      if (!same) frame = await next();
    } else if (same && local && !more) {
      labelChanged = await buttonRenamed(step, observation, this, signal);
      if (labelChanged) same = false;
    }
    signal.throwIfAborted();
    // Remember how the seats looked before the first one was clicked. Any
    // other input may scroll or zoom the map or open another page.
    const seat = local && step.action === "click" && isSeat(step.target);
    if (!seat) this.seats = null;
    else if (!same && this.seats?.window !== observation.window)
      this.seats = {
        frame: observation.frame,
        window: observation.window,
        told: new Set(),
      };
    this.unverified = same;
    this.unverifiedClick = same && local;
    this.retry = this.unverified ? this.attempt : null;
    this.cached = { frame, at: performance.now() };
    // Another complete call can arrive in this same model response.
    // Keep its baseline, but never reuse the previous control identities.
    this.observation = { frame, map: null, window: this.activeWindow() };
    if (labelChanged) return renamed;
    if (closed) return closedSend;
    if (focused && !this.unverified) return focusedField;
    return this.unverified
      ? (local ? uncertainClick : uncertain) +
          (seat ? seatMissed : "") +
          (more ? " Remaining actions were skipped." : "")
      : changed + (seat ? seatChanged : "");
  }
}
module.exports = {
  Guard,
  Changed,
  needsReview,
  mutates,
  missedClick,
  renamed,
  isSeat,
};
