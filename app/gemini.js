const WebSocket = require("ws");
const { voices, chosen } = require("./voices");
const { isDeepStrictEqual } = require("node:util");
const { setTimeout: delay } = require("node:timers/promises");
const {
  validate,
  local,
  launchRequest,
  declinedAction,
  correctedLaunch,
} = require("./commands");
const { matchLabel, readWords } = require("./pointing");
const { isLoud } = require("./speech");
const { google, router } = require("./gemini-wire");
const { liveModels } = require("./providers");
const { operations: windowOps, windowTarget } = require("./window-control");
const { missedClick } = require("./controls/guard");
const { asksProfile } = require("./chrome-profiles");

const jpeg = "data:image/jpeg;base64,";
const frameInterval = 1000;
// On a slow uplink the voice goes first. Background frames wait until less
// than this is left to send, and come less often from then on.
const backlog = 64 * 1024;
const slowestInterval = 4000;
const failedStep =
  /^(?:That request|The \w+ step) did not work:|Another application is in front|could not verify|not in front/i;

// Live normally sends deltas. A resumed stream can also send a cumulative
// transcript. Keep literal dictation intact, especially repeated words.
function joinSpeech(previous, chunk) {
  if (
    !previous ||
    /^(?:type|write|dictate|likho|लिखो)(?:\s|$)/iu.test(previous)
  )
    return (previous || "") + chunk;
  const head = previous.trim(),
    next = chunk.trimStart();
  if (
    head &&
    (next === head || next.toLowerCase().startsWith(head.toLowerCase() + " "))
  )
    return next;
  if (/\s$/u.test(previous) || /^\s/u.test(chunk)) return previous + chunk;
  // Some providers omit the space between complete words. Never add one
  // inside an arbitrary name, dictated value or partial word.
  if (
    /^(?:mat|nahi|nahin|don't|don’t|do not|and|then|aur|phir|मत|नहीं|और|फिर)(?:\s|$)/iu.test(
      next,
    ) ||
    (/(?:^|\s)(?:scroll|new|naya|naye|tab|khol|kar|स्क्रॉल|नया|नए|टैब|खोल|कर)$/iu.test(
      head,
    ) &&
      /^(?:up|down|upar|neeche|tab|khol|kholo|kar|karo|lo|do|ऊपर|नीचे|टैब|खोल|खोलो|कर|करो|दो|लो)(?:\s|[.!?।]|$)/iu.test(
        next,
      ))
  )
    return previous + " " + chunk;
  return previous + chunk;
}

function quickVoiceRequest(task) {
  return (
    ["scroll", "new_tab", "browser_control", "visit", "keys"].includes(
      task?.kind,
    ) ||
    (task?.kind === "calculation" && !task.show) ||
    (task?.kind === "target" && task.gesture === "move")
  );
}

// A short answer to the question the last request ended with, not a new one.
const order =
  /^(?:please |now |ok |okay |and |then )*(?:open|close|play|pause|search|scroll|go|click|press|type|write|send|check|show|tell|find|book|take|start|launch|minimi[sz]e|maximi[sz]e|move|what|how|why|who)\b/i;
const answers = (text) =>
  text.split(/\s+/).length <= 14 &&
  !/^(?:stop|cancel|never ?mind|leave it|forget it|nothing)\b/i.test(text) &&
  (!order.test(text) ||
    /\b(?:one|first|second|third|fourth|fifth|sixth|last|number|profile|option|\d+)\b/i.test(
      text,
    ));
// The words that say what a question is about, such as "T20" and "ODI".
const filler =
  /^(?:an?|and|are|as|at|be|can|could|did|do|for|have|in|is|it|like|me|of|on|one|or|please|should|so|the|them|there|these|this|to|use|want|what|which|with|would|you|your)$/;
const meaning = (text) =>
  new Set(
    text
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]{2,}/gu)
      ?.filter((w) => !filler.test(w)),
  );
const goOn = ({ asked }) =>
  "This was the answer to your question. Go on with the user's first request now, step by step, until it is done. Do not ask what they want: " +
  JSON.stringify(asked);
// The model asks again what was just answered.
function asksAgain(question, reply) {
  // The request is known already, so this asks for nothing new.
  if (
    /\b(?:what (?:would you like|do you want|should i do|can i (?:do|help))(?: (?:me )?to do)?(?: (?:next|now|for you|with (?:it|that|chrome)))*|how (?:can|may) i help(?: you)?)(?: \w+)?\s*\?/i.test(
      reply,
    )
  )
    return true;
  const before = meaning(question),
    now = [...meaning(reply)];
  return (
    now.length > 0 &&
    ((before.has("chrome") && now.some((w) => /^profiles?$/.test(w))) ||
      now.filter((w) => before.has(w)).length / now.length >= 0.6)
  );
}

// The model says that something can't be had, after a click or when it was asked
// to check or book something. That may be a guess, from a label or from memory.
const deniesIt = (turn) =>
  (!!turn.last?.includes("click") ||
    /\b(?:check|find|see|show|shows|book|booking|tickets?|tckts?|seats?|available|availability|buy|order|slots?)\b/i.test(
      turn.asked || "",
    )) &&
  /\b(?:unavailable|sold out|coming soon|releas(?:es|ing) (?:on|in|tomorrow|next|this)|(?:already )?(?:booked|taken|reserved)|no (?:shows?|tickets?|seats?|slots?|showtimes?|bookings?)|(?:(?:not|cannot|never)|n['’]t)\b[^.!?]{0,40}\b(?:available|open(?:ed)?|started|released|out|playing|listed|be (?:booked|bought|selected|chosen|clicked)|book|buy|bookable|selectable|registers?|selection|yet))\b/i.test(
    turn.reply || "",
  );

// Before the socket opens, a transport error says nothing about the API key.
// Match only known codes. The error text can contain a credential or URL.
function openingFailure(code) {
  switch (code) {
    case "ECONNREFUSED":
      return "The Gemini Live connection was refused. Check your network or proxy settings.";
    case "ENETUNREACH":
    case "EHOSTUNREACH":
    case "ENETDOWN":
      return "Could not reach Gemini Live. Check your network or proxy settings.";
    case "CERT_NOT_YET_VALID":
    case "CERT_HAS_EXPIRED":
    case "CERT_REVOKED":
    case "CERT_UNTRUSTED":
    case "CERT_REJECTED":
    case "CERT_SIGNATURE_FAILURE":
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "SELF_SIGNED_CERT_IN_CHAIN":
    case "UNABLE_TO_GET_ISSUER_CERT":
    case "UNABLE_TO_GET_ISSUER_CERT_LOCALLY":
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
    case "ERR_TLS_CERT_ALTNAME_INVALID":
      return "Could not verify the Gemini Live server certificate. Check your device clock or contact your network administrator.";
    default:
      return "Gemini Live connection failed. Try again.";
  }
}

// One capture at a time. Skip unchanged background frames.
// A tool result must never be paired with a frame taken before the action.
class ScreenStream {
  constructor(frame, send, error, waiting) {
    this.frame = frame;
    this.send = send;
    this.error = error;
    this.waiting = waiting;
    this.interval = frameInterval;
    this.lastSent = -Infinity;
    this.controller = new AbortController();
  }
  close() {
    clearTimeout(this.timer);
    this.controller.abort();
    this.previous = null;
  }
  // The person's request always gets its frame. Only background ones may wait.
  async update(inline = false, background = false) {
    const { signal } = this.controller;
    while (this.reading) await this.reading;
    if (signal.aborted) return;
    clearTimeout(this.timer);
    this.reading = this.capture(signal, inline, background);
    try {
      return await this.reading;
    } finally {
      this.reading = null;
      if (!signal.aborted && this.continuous)
        this.timer = setTimeout(
          () => this.update(false, true).catch(this.error),
          this.interval,
        );
    }
  }
  // A frame that waits is dropped, not queued. The next one is newer, and
  // `previous` stays the last one the model has seen.
  crowded() {
    if (!this.previous || !(this.waiting?.() > backlog)) return false;
    this.interval = Math.min(slowestInterval, this.interval * 2);
    return true;
  }
  async capture(signal, inline, background) {
    if (background && this.crowded()) return;
    let frame = await this.frame(this.continuous);
    // Gemini's ordered content and tool responses accept an inline image.
    // This keeps a new observation tied to the exact request that needs it.
    if (inline && !signal.aborted) {
      if (!frame?.startsWith(jpeg))
        throw Error("Missing Gemini Live screen frame.");
      this.previous = frame;
      return frame.slice(jpeg.length);
    }
    if (signal.aborted || !frame || this.previous === frame) return;
    const wait = this.lastSent + frameInterval - performance.now();
    if (wait > 0) {
      // A just-completed action may still have the same view. In that case
      // we already returned above, without holding up the tool response.
      await delay(Math.ceil(wait), null, { signal }).catch(() => {});
      if (signal.aborted) return;
      frame = await this.frame(this.continuous);
    }
    if (signal.aborted || !frame || this.previous === frame) return;
    if (!frame.startsWith(jpeg))
      throw Error("Gemini Live needs a JPEG screen frame.");
    if (background) {
      if (this.crowded()) return;
      this.interval = Math.max(frameInterval, this.interval * 0.9);
    }
    this.send(frame.slice(jpeg.length));
    this.lastSent = performance.now();
    this.previous = frame;
  }
}

class Gemini {
  constructor(key, callbacks, Socket = WebSocket) {
    Object.assign(this, callbacks);
    this.Socket = Socket;
    this.direct = this.provider === "gemini";
    if (!liveModels[this.provider]?.includes(this.model))
      throw Error("Choose a Gemini Live model in Settings.");
    if (
      !key ||
      (!this.direct && !key.startsWith("sk-or-")) ||
      (this.direct && key.startsWith("sk-"))
    )
      throw Error(
        this.direct
          ? "Add a Google Gemini API key in Settings."
          : "Add an OpenRouter API key in Settings.",
      );
    this.wire = (this.direct ? google : router)(
      key,
      this.model,
      this.preferences,
      this.outputVoice,
    );
    // Through OpenRouter the voice is the service's own, so it plays as it is.
    this.tempo = this.direct ? voices[chosen(this.outputVoice)].tempo : 1;
    this.rate = this.wire.rate;
    this.seen = new Set();
  }
  async voiceReady() {
    await this.connect();
  }
  connect() {
    if (this.closed) return Promise.resolve();
    return (this.connection ??= this.open());
  }
  open(retry = true) {
    return new Promise((resolve, reject) => {
      const { url, headers } = this.wire;
      const ws = (this.ws = new this.Socket(url, {
        headers,
        perMessageDeflate: false,
        handshakeTimeout: 10000,
      }));
      const current = () => !this.closed && ws === this.ws;
      const fail = (message) => {
        if (!current()) return;
        if (this.ready) this.fail(message);
        else {
          reject(Error(message));
          this.disconnect();
        }
      };
      const setup = () => this.send(this.wire.setup(this.handle));
      this.finishConnect = resolve;
      this.timeout = setTimeout(
        () => fail("Gemini Live connection timed out."),
        15000,
      );
      const retryHandshake = () => {
        // No session was established, so no input or action is replayed.
        this.finishConnect = null;
        this.disconnect({ keepDeadline: true });
        const retrying = delay(400).then(() =>
          this.closed || this.connection !== retrying
            ? undefined
            : this.open(false),
        );
        this.connection = retrying;
        resolve(retrying);
      };
      let opened = false;
      ws.on("open", () => {
        opened = true;
        if (current() && this.direct) setup();
      });
      ws.on("error", (error) => {
        if (!current()) return;
        // The socket URL may contain a key. Never display the raw error.
        // ws emits a code-less handshake timeout before the setup timer fires.
        if (
          !opened &&
          (error?.code === "ETIMEDOUT" ||
            error?.message === "Opening handshake has timed out")
        )
          return fail("Gemini Live connection timed out.");
        switch (error?.code) {
          case "ECONNRESET":
            if (retry && !opened) return retryHandshake();
            return fail(
              "Gemini Live connection was reset. Check your network and try again.",
            );
          case "ENOTFOUND":
          case "EAI_AGAIN":
            return fail(
              "Could not resolve the Gemini Live server. Check your network and DNS.",
            );
          default:
            if (!opened) {
              const message = openingFailure(error?.code);
              return fail(this.tr?.(message) ?? message);
            }
            fail(
              "Gemini Live connection failed. Check your network and API key.",
            );
        }
      });
      ws.on("unexpected-response", (_, res) => {
        res.resume();
        if (!current()) return;
        if (retry && res.statusCode === 503) return retryHandshake();
        fail(
          {
            401: "Check your Gemini Live provider key.",
            402: "OpenRouter needs more credits.",
            403: "Check your API key and access to this Live model.",
            429: "Gemini Live rate limit reached. Try again shortly.",
            503: "Gemini Live is temporarily unavailable. Try again shortly.",
          }[res.statusCode] ||
            "Gemini Live refused the connection (" + res.statusCode + ").",
        );
      });
      ws.on("close", (code) =>
        fail(
          code === 1008 || code === 1007
            ? "Check your API key and access to " + this.model + "."
            : "Gemini Live disconnected. Start again to reconnect.",
        ),
      );
      ws.on("message", (data) => {
        if (!current()) return;
        let event;
        try {
          event = this.wire.read(JSON.parse(data));
        } catch {
          return fail("Invalid Gemini Live message.");
        }
        if (event.error)
          return fail(
            "Gemini Live request failed. Check model access and quota.",
          );
        if (event.setup) return setup();
        if (event.ready && !this.ready) {
          clearTimeout(this.timeout);
          this.ready = true;
          this.finishConnect = null;
          this.screen = new ScreenStream(
            this.frame,
            (data) => this.send(this.wire.image(data)),
            (e) => fail(e.message),
            () => ws.bufferedAmount,
          );
          if (this.streaming) this.startVideo();
          resolve();
          return;
        }
        if (this.ready) this.receive(event).catch((e) => fail(e.message));
      });
    });
  }
  send(message) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(message));
  }
  startVideo() {
    const screen = this.screen;
    screen.continuous = true;
    screen.update().catch((e) => {
      if (screen === this.screen) this.fail(e.message);
    });
  }
  audio(bytes) {
    if (this.closed || !this.ready) return;
    const data = Buffer.from(bytes);
    if (data.length !== this.rate / 25) return;
    if (!this.streaming) {
      this.streaming = true;
      this.startVideo();
    }
    // Bound the backlog on a slow uplink. Acting on seconds-old input is unsafe.
    if (this.ws.bufferedAmount > 1024 * 1024)
      return this.fail("Gemini Live upload stalled. Check your connection.");
    this.send(this.wire.audio(data.toString("base64")));
    // Some utterances get no server event at all. Use the 20 ms microphone
    // blocks only for feedback, never to authorize a desktop action.
    if (!this.turn && this.missed) {
      if (isLoud(data)) {
        this.inputRun = (this.inputRun || 0) + 1;
        if (this.inputRun >= 8 || this.quietBlocks != null)
          this.quietBlocks = 0;
      } else {
        this.inputRun = 0;
        if (this.quietBlocks != null && ++this.quietBlocks >= 300) {
          this.quietBlocks = null;
          this.speaking = false;
          this.missed();
          this.renewIfIdle();
        }
      }
    }
    // OpenRouter can deliver speech_stopped without a speech_started event.
    // Cancel a running batch locally while the provider detects the new turn.
    if (!this.direct && this.turn) {
      this.loud = isLoud(data) ? this.loud + 1 : 0;
      if (this.loud >= 4) this.barge();
    }
  }
  begin() {
    this.localReceipt = null;
    this.feedbackUntil = 0;
    this.inputRun = 0;
    this.quietBlocks = null;
    this.turn?.controller.abort();
    const turn = (this.turn = {
      rounds: 0,
      foreground: this.activeTarget?.("active"),
      reply: "",
      controller: new AbortController(),
    });
    this.loud = 0;
    this.arm();
    this.prepare?.();
    this.status("Thinking…");
    this.deadline(turn);
    return turn;
  }
  // Count only pauses after delivered characters. Reserving time for the
  // whole string would also extend approval waits and stalled actions.
  typingPause(ms) {
    if (this.turn?.pending) this.turn.pacing += ms;
  }
  deadline(turn) {
    clearTimeout(this.timer);
    turn.pacing = 0;
    const expire = () => {
      if (this.turn !== turn) return;
      if (turn.pacing) {
        this.timer = setTimeout(expire, turn.pacing);
        turn.pacing = 0;
        return;
      }
      this.fail("Gemini Live timed out. Start again to retry.");
    };
    const local = turn.pending && turn.desktop;
    this.timer = setTimeout(
      expire,
      local?.kind === "plan" ||
        local?.kind === "studio" ||
        local?.kind === "workspace" ||
        local?.kind === "resume"
        ? 120000
        : 30000,
    );
  }
  async ask(text) {
    if (this.closed) return;
    const turn = this.begin();
    turn.preparing = true;
    await this.connect();
    if (this.turn !== turn) return;
    const data = await this.screen.update(this.direct);
    if (this.turn !== turn) return;
    if (!this.screen.previous?.startsWith(jpeg))
      throw Error("Gemini Live needs a JPEG screen frame.");
    this.expect(turn, text);
    const hint = this.observe && (await this.observe(this.screen.previous));
    if (this.turn !== turn) return;
    turn.observed = true;
    turn.preparing = false;
    const words = turn.resume ? text + "\n" + goOn(turn.resume) : text;
    for (const message of this.wire.text(
      hint ? hint + "\n" + words : words,
      data,
    ))
      this.send(message);
  }
  // The question that is still open when a request ends, or nothing.
  wait(turn, question) {
    this.waiting =
      question && turn.asked && !turn.declined
        ? {
            asked: turn.resume?.asked || turn.asked,
            question,
            until: performance.now() + 300000,
          }
        : null;
  }
  // Only constrain the next tool call. A transcript never triggers input by itself.
  expect(turn, raw) {
    if (turn.rounds || typeof raw !== "string") return;
    if (this.streaming) raw = require("./browser-voice").liveBrowserSpeech(raw);
    raw = correctedLaunch(raw, this.language);
    turn.asked = raw.trim().slice(0, 500);
    // "The second one" is worth nothing alone. Keep what it was asked for.
    // Speech arrives in pieces, so this runs several times in one turn.
    if (turn.open === undefined) {
      turn.open = this.waiting || null;
      this.waiting = null;
    }
    const { open } = turn;
    turn.resume =
      open && performance.now() < open.until && answers(raw.trim())
        ? open
        : null;
    if (turn.resume)
      turn.asked =
        open.asked.slice(0, 700) +
        " (Potato asked: " +
        open.question.slice(0, 200) +
        " The user answered: " +
        turn.asked.slice(0, 200) +
        ")";
    turn.declined = declinedAction(raw);
    turn.possibleLaunch = null;
    turn.command =
      /^(?:(?:please|potato|bhai|ab)[, ]+)*(?:open|click|press|close|switch|move|minimi[sz]e|maximi[sz]e|scroll|type|save|select|attach|send|arrange|launch|double[ -]click|right[ -]click)\s|(?:^|\s)(?:kholo|khol do|karo|kar do|kar de|खोलो|खोल दो|करो|कर दो|कर दे)[.!?।]*$/iu.test(
        raw.trim(),
      );
    // Replace a partial match when the next piece of speech arrives.
    // Only the user's transcript can choose a local desktop request.
    turn.desktop =
      !turn.declined && this.performDesktop && this.desktopRequest?.(raw);
    // The AI tells about an earlier chat aloud. It looks it up with recall.
    if (this.streaming && turn.desktop?.op === "history") turn.desktop = null;
    if (turn.desktop) {
      if (turn.desktop.kind === "new_tab") this.prepareTabs?.();
      turn.launch = turn.builtin = turn.target = turn.afterLaunch = null;
      return;
    }
    const text = raw
      .trim()
      .replace(/[.!?]+$/, "")
      .trim();
    const step = local(text, this.language);
    // English speech recognition can spell "kholo" phonetically. Only
    // constrain an independently proposed launch of the same known app.
    // This hint alone must never open an app or change dictated text.
    if (this.streaming && !step && !turn.declined) {
      const match =
        /^([\p{L}\d]+(?: [\p{L}\d]+){0,2}) (?:[ck]h?ol[ao]|खोला|कोला|कोलो)[।.]?$/iu.exec(
          text,
        );
      const candidate = match && local("open " + match[1], this.language);
      if (candidate?.action === "open" && windowTarget(candidate.text)) {
        turn.possibleLaunch = candidate;
        turn.command = true;
      }
    }
    turn.launch =
      step?.action === "open"
        ? { step }
        : !step
          ? launchRequest(raw.trim(), this.language)
          : null;
    if (/\btabs?\b|टैब/i.test(text)) this.prepareTabs?.();
    turn.builtin =
      step?.action === "open" ||
      step?.action === "scroll" ||
      ["close_tab", "save_screenshot", "select_file", "attach_file"].includes(
        step?.action,
      ) ||
      /^press space$/i.test(text) ||
      windowOps.includes(step?.action)
        ? step
        : null;
    // "Open Chrome profile 2" as an answer is only the next step of the work.
    if (turn.resume && turn.builtin?.action === "open") {
      turn.launch = { step: turn.builtin, remaining: turn.resume.asked };
      turn.builtin = null;
    }
    turn.afterLaunch = null;
    if (turn.launch?.remaining && process.platform === "win32") {
      const next = local(turn.launch.remaining, this.language);
      if (
        windowTarget(turn.launch.step.text) &&
        ["snap_left", "snap_right"].includes(next?.action) &&
        (next.text === "active" || next.text === turn.launch.step.text)
      ) {
        turn.builtin = turn.launch.step;
        turn.afterLaunch = { action: next.action, text: turn.launch.step.text };
      }
    }
    turn.target = /^(?:point (?:at|to)|highlight) (?:the )?(.{1,120})$/i.exec(
      text,
    )?.[1];
    if (turn.target && this.screen?.previous) {
      turn.reading = this.findLabel(
        this.screen.previous,
        turn.target,
        turn.controller.signal,
        turn,
      );
    }
  }
  // Transcript fragments refine the target on one frame. Read its words once
  // per turn, so the cache ends with the turn.
  findLabel(frame, text, signal, turn = {}) {
    if (turn.ocr?.frame !== frame)
      turn.ocr = { frame, words: this.readWords(frame, signal) };
    return turn.ocr.words.then(
      (r) => r && matchLabel(r.words, text, r.width, r.height),
    );
  }
  readWords(frame, signal) {
    return readWords(frame, signal);
  }
  async receive(e) {
    if (e.resume) this.handle = e.resume.resumable ? e.resume.newHandle : null;
    if (e.renew) {
      this.renew = true;
      return this.renewIfIdle();
    }
    if (e.cost != null) this.cost?.(e.cost);
    // Gemini can send two end markers (transcription and voice activity)
    // and a late tool request for a command already handled on this device.
    if (
      e.started ||
      (e.transcript?.trim() &&
        !(e.ended && this.localReceipt?.phrase === e.transcript.trim()))
    )
      this.localReceipt = null;
    if (
      this.direct &&
      this.streaming &&
      performance.now() < this.localReceipt?.until &&
      !e.interrupted &&
      !e.cancelled?.length
    ) {
      const late = e.calls?.filter(
        (c) =>
          c.name === "desktop" &&
          typeof c.id === "string" &&
          c.id &&
          !this.seen.has(c.id),
      );
      if (late?.length) {
        this.finishTools(
          late.map(({ id, name }) => {
            this.seen.add(id);
            return {
              id,
              name,
              response: { output: "Already handled locally. Do not repeat." },
            };
          }),
          false,
        );
      }
      if (e.ended || late?.length) return;
    }
    if (e.started) this.speaking = true;
    if (
      e.started ||
      e.interrupted ||
      e.cancelled?.some(
        (id) =>
          this.turn?.pending?.has(id) ||
          this.turn?.deferred?.some((call) => call.id === id),
      )
    ) {
      this.barge();
      this.collecting = !!(this.direct && e.started);
      // A new utterance may arrive alongside cancellation of the previous one.
      if (!e.transcript?.trim()) return;
      e = {
        spoken: true,
        transcript: e.transcript,
        ended: e.ended,
        done: e.done,
      };
    }
    if (
      this.streaming &&
      (e.spoken || (this.collecting && (e.calls?.length || e.ended)))
    ) {
      if (e.spoken || e.ended || e.done) this.speaking = false;
      if (!this.turn) this.begin();
    }
    const turn = this.turn;
    // A short spoken result can arrive after the desktop request finishes.
    // No new action is ever accepted in this audio-only interval.
    if (!turn && this.streaming && performance.now() < this.feedbackUntil) {
      if (e.audio?.length) {
        for (const chunk of e.audio) this.playAudio?.(chunk);
        this.feedbackUntil = performance.now() + 1500;
      }
      return;
    }
    // Never let a frame, a greeting or a late response initiate desktop input.
    if (!turn || turn.preparing) return;
    if (e.transcript && this.streaming) {
      // Google streams input transcription in fragments; OpenRouter sends it whole.
      turn.heard = this.direct
        ? joinSpeech(turn.heard, e.transcript)
        : e.transcript;
      this.expect(turn, turn.heard);
      this.heard?.(turn.heard);
      this.deadline(turn);
    }
    if (turn.toolTurn && !turn.pending && (e.delta || e.audio?.length))
      turn.toolTurn = false;
    // A spoken promise may arrive before any tool call. Never play it as
    // feedback for an action we haven't dispatched or couldn't verify.
    const holdReply =
      (this.direct &&
        !turn.rounds &&
        !turn.heard?.trim() &&
        (turn.emptyBoundary || e.ended)) ||
      (this.collecting &&
        (!turn.heard?.trim() || turn.deferred?.length || e.calls?.length)) ||
      turn.desktop ||
      turn.pending ||
      turn.unconfirmed ||
      (!turn.rounds &&
        (turn.launch || turn.builtin || turn.command || turn.declined));
    if (!holdReply && this.streaming && e.audio?.length) {
      for (const chunk of e.audio) {
        if (isLoud(chunk)) turn.audible = true;
        this.playAudio?.(chunk);
      }
      this.deadline(turn);
    }
    if (e.delta) {
      turn.reply += e.delta;
      if (!holdReply) this.status(turn.reply);
      // Audio playback can outlast the transcript by more than a second.
      if (!holdReply && !turn.previewed && !turn.rounds && turn.reply.trim()) {
        turn.previewed = true;
        this.preview?.(turn.reply);
      }
      this.deadline(turn);
    }
    // An early tool packet is not an end-of-speech signal. Some providers
    // omit ACTIVITY_END after barge-in but do send a completed model turn.
    // Only use that boundary after the transcript has settled. Never use a
    // timer on its own to authorize input.
    if (this.direct && this.streaming && !turn.rounds) {
      if (e.ended && !turn.heard?.trim()) turn.emptyBoundary = true;
      // A late activity marker alone cannot authorize a keyboard or mouse
      // event. A visual annotation (for example a point) changes no app.
      if (
        turn.emptyBoundary &&
        e.calls?.some((c) =>
          c.args?.steps?.some?.(
            (s) => !["label", "box", "wait", "recall"].includes(s?.action),
          ),
        )
      ) {
        turn.voiceEnded = true;
        this.collecting = true;
      }
      if (e.ended && quickVoiceRequest(turn.desktop)) this.collecting = true;
    }
    if (this.direct && this.streaming && this.collecting && !turn.rounds) {
      if (e.calls?.length) {
        if (!turn.deferred) turn.proposedFor = turn.heard;
        turn.deferred = (turn.deferred || []).concat(e.calls).slice(0, 41);
        e = { ...e, calls: undefined };
      }
      if (e.ended) turn.voiceEnded = true;
      if (e.done) turn.deferredDone = true;
      if (!(turn.voiceEnded || turn.deferredDone) || turn.settling) return;
      // ws.message handlers run concurrently. Keep collecting during the
      // grace interval so a late tool packet can't bypass a correction.
      turn.settling = true;
      let heard;
      do {
        heard = turn.heard;
        await delay(turn.voiceEnded ? 160 : 220);
        if (
          this.turn !== turn ||
          turn.controller.signal.aborted ||
          turn.pending ||
          turn.rounds ||
          !this.collecting
        )
          return;
      } while (heard !== turn.heard && !turn.declined);
      turn.settling = false;
      // End-of-audio can precede the first word. Wait for the transcript
      // or model completion instead of trusting a proposed click by itself.
      if (!turn.heard?.trim() && !turn.deferredDone) return;
      this.collecting = false;
      if (
        !turn.heard?.trim() ||
        (turn.deferred?.length &&
          (!turn.voiceEnded || turn.proposedFor !== turn.heard) &&
          !(
            turn.desktop ||
            turn.launch ||
            turn.builtin ||
            turn.target ||
            turn.possibleLaunch
          ))
      ) {
        // Never apply stale tool arguments to a changed or incomplete request.
        turn.declined = true;
        turn.launch = turn.builtin = turn.desktop = turn.target = null;
      }
      e = { ...e, ended: turn.voiceEnded };
    }
    if (turn.deferredDone) {
      delete turn.deferredDone;
      e = { ...e, done: true };
    }
    if (turn.deferred) {
      const batch = turn.deferred.concat(e.calls || []);
      delete turn.deferred;
      if (!turn.heard?.trim()) turn.declined = true;
      return this.execute(turn, [
        ...new Map(batch.map((c) => [c.id, c])).values(),
      ]);
    }
    if (e.calls?.length) return this.execute(turn, e.calls);
    // The explicit boundary and grace interval above are enough for a
    // complete local navigation instruction. No extra inference round.
    if (
      this.direct &&
      this.streaming &&
      e.ended &&
      !e.done &&
      !turn.rounds &&
      !turn.declined &&
      quickVoiceRequest(turn.desktop)
    ) {
      return this.localDesktop(turn, []);
    }
    if (e.done) {
      // Native NON_BLOCKING tools close the originating model turn before
      // generating a follow-up. The router folds the calls into response.done.
      if (turn.toolTurn) {
        turn.toolTurn = false;
        return;
      }
      if (turn.pending) return;
      // A complete scroll request can receive just a spoken acknowledgement.
      // Use the transcript's direction once even on clients with only act().
      if (
        !turn.desktop &&
        !turn.rounds &&
        !turn.declined &&
        this.streaming &&
        turn.heard?.trim() &&
        turn.builtin?.action === "scroll"
      )
        turn.desktop = { kind: "scroll", dy: turn.builtin.dy };
      // Google sometimes sends just a verbal reply. A completed, recognized
      // local command can run without a model plan. Partial audio never can.
      if (
        turn.desktop &&
        !turn.rounds &&
        !turn.declined &&
        this.streaming &&
        turn.heard?.trim()
      )
        return this.localDesktop(turn, []);
      // A model sometimes ends the response with "VS Code is open".
      // Give it one fresh observation and the unfinished part, never replay
      // an action. A question from the model should reach the user as-is.
      const missingLaunch = !turn.rounds && turn.launch;
      const missingWindow =
        !turn.rounds && windowOps.includes(turn.builtin?.action);
      const missingDesktop = !turn.rounds && turn.desktop;
      const unfinished =
        missingDesktop || missingLaunch || missingWindow || turn.remaining;
      const asking = /[?？]/u.test(turn.reply);
      if (unfinished && !turn.reminded && !asking) {
        turn.reminded = true;
        turn.reply = "";
        turn.preparing = true;
        const data = await this.screen.update(this.direct);
        if (this.turn !== turn) return;
        turn.preparing = false;
        this.deadline(turn);
        for (const message of this.wire.text(
          missingDesktop
            ? "No action was sent. Call desktop once with a wait step for Potato to run the local request."
            : missingWindow
              ? "No window action was sent. Call desktop once with the requested window step or ask a short question if blocked. Requested step: " +
                JSON.stringify(turn.builtin)
              : missingLaunch
                ? "No app action was sent. Use desktop to open the requested app, then inspect the screen before continuing. Ask a short question if blocked. App and remaining user instructions: " +
                  JSON.stringify(turn.launch)
                : "The app launch was only the first step. Inspect the new screen. Continue the remaining request, or ask one specific question if blocked. Remaining user request: " +
                  JSON.stringify(turn.remaining),
          data,
        ))
          this.send(message);
        return;
      }
      // One look at the fresh screen before calling the request finished.
      // Only an answer about a video has to wait for this.
      let wrong =
        !unfinished &&
        !turn.declined &&
        (turn.claims || 0) < 2 &&
        this.checkClaim?.(turn.reply);
      if (wrong) {
        wrong = await Promise.resolve(wrong).catch(() => "");
        if (this.turn !== turn) return;
      }
      if (wrong) {
        turn.claims = (turn.claims || 0) + 1;
        this.stopAudio?.();
      }
      const gap = wrong || (!unfinished && this.loose(turn, asking));
      if (gap) {
        turn.checks = (turn.checks || 0) + 1;
        turn.unconfirmed = null;
        turn.reply = "";
        turn.preparing = true;
        const data = await this.screen.update(this.direct);
        if (this.turn !== turn) return;
        const hint = this.observe && (await this.observe(this.screen.previous));
        if (this.turn !== turn) return;
        turn.preparing = false;
        this.deadline(turn);
        for (const message of this.wire.text(
          (hint ? hint + "\n" : "") +
            gap +
            " If the whole request is already done, call no tool and give the result or answer in one or two short sentences. If it did not work, say so plainly. The user's request: " +
            JSON.stringify(turn.asked),
          data,
        ))
          this.send(message);
        return;
      }
      turn.controller.abort();
      this.turn = null;
      clearTimeout(this.timer);
      this.wait(turn, asking && turn.reply.trim());
      const reply =
        turn.declined && !turn.rounds
          ? "No action taken."
          : !asking && turn.unconfirmed
            ? turn.unconfirmed
            : !asking &&
                !turn.rounds &&
                turn.command &&
                !unfinished &&
                !turn.declined
              ? "No desktop action was sent. Please repeat the command."
              : !asking && missingDesktop
                ? "I didn't receive an action. Please repeat the command."
                : !asking && missingWindow
                  ? "The window didn't change. Which app should I use?"
                  : !asking && missingLaunch
                    ? "I couldn't open the app. What is its exact name?"
                    : turn.remaining && !asking
                      ? "The app step finished, but the rest is not verified. What should I work on inside the app?"
                      : turn.reply.trim();
      if (this.streaming && !turn.rounds && !reply && !turn.audible) {
        if (this.missed) this.missed();
        else this.done("Didn’t catch that. Try again?");
      } else
        this.done(
          reply || (turn.audible && !turn.rounds ? "Voice reply" : "Done"),
          turn.unconfirmed || turn.declined || (!turn.rounds && turn.command)
            ? "note"
            : undefined,
        );
      this.renewIfIdle();
    }
  }
  // What is probably still open when the model stops, or undefined.
  // Each reason is raised once, so a request can never loop on a check.
  loose(turn, asking) {
    if (turn.declined || !turn.asked || (turn.checks || 0) >= 3) return;
    const once = (kind, text) => {
      turn.raised ??= new Set();
      if (turn.raised.has(kind)) return;
      turn.raised.add(kind);
      return text;
    };
    const unproven = deniesIt(turn);
    const again =
      asking && turn.resume && asksAgain(turn.resume.question, turn.reply);
    if (again) {
      const text = once(
        "answered",
        "The user already answered that. Do not ask it again. " +
          goOn(turn.resume),
      );
      if (text) {
        this.stopAudio?.();
        return text;
      }
    }
    if (!turn.attempted && !unproven) return;
    // A send, payment or deletion with an unclear result always ends here.
    if (
      turn.unconfirmed &&
      (turn.raised?.has("unconfirmed") || !this.settle?.())
    )
      return;
    // "No" is an answer only after the real page was seen on the screen.
    if (unproven) {
      const look = once(
        "unavailable",
        "Do not say that yet: check it on the screen first. A label such as releases tomorrow or coming soon, a date, what you know already, or a click without effect is no proof. Tickets are often sold before the release day. Open the page where it is really booked, sold or shown, such as the movie's own page and its Book tickets button, choose the date and read the times there. On a seat map compare the seats with the legend: an outlined box is usually available, a grey one is sold and a filled one is chosen. If a seat looks available, click the middle of the first one once, then look: one click can choose all the seats. Give the answer only when the screen shows it, and say what you saw.",
      );
      if (look) {
        // Don't go on speaking an answer that nobody has checked.
        this.stopAudio?.();
        return look;
      }
    }
    // The person already asked for all of it. Only a real gap is a question.
    // "Which one do you want?" and "the 4 PM or the 7 PM show?" are real ones.
    if (asking)
      return !/(?:^|[.!:,;]\s*)(?:which|when|where|who|how (?:many|much)|what (?:time|date|day|size|kind))\b|\bor (?!anything|something|not|stop|should|do\b|would)/i.test(
        turn.reply,
      ) &&
        /\b(?:would you like|do you want|should i|shall i|want me to|may i|did you mean me to)\b/i.test(
          turn.reply,
        )
        ? once(
            "permission",
            "Do not ask whether to go on. If the next step is part of the request, do it now. If you need a detail that only the user knows, ask just for that. Never book, pay, send or delete unless the request says so.",
          )
        : undefined;
    if (turn.unconfirmed)
      return once(
        "unconfirmed",
        "The last input had no confirmed effect. Look at this new screen. Continue with the correct visible control, never the same input again.",
      );
    // A confirmed send, payment or deletion is the end. Never invite another.
    if (turn.lastEffect && turn.lastEffect !== "none") return;
    // Dictation and code end with the typing itself.
    const writing =
      /\b(?:type|write|dictate|likho|code|program|draft|note)\b/i.test(
        turn.asked,
      );
    if (turn.last === "type")
      return writing
        ? undefined
        : once(
            "typed",
            "The text was typed but nothing was chosen or submitted yet. Look at this new screen. Click the matching suggestion if there is one. Otherwise press enter or click the button for it, unless the user asked to stop there.",
          );
    // "Open X", or several things in one sentence: is all of it done?
    if (
      /\b(?:open|go to|visit|play|watch|log ?in|sign ?in|search|find|check|book|select|choose|and|then|kholo|khol|chalao|aur|phir)\b/i.test(
        turn.asked,
      )
    )
      return once(
        "whole",
        "Compare this new screen with every part of the request. If a part is still open, do it now: a page of search results, a selected but unopened file, or a place, date or item that is not set yet is not finished.",
      );
  }
  renewIfIdle() {
    if (!this.renew || this.turn || this.speaking || this.closed) return;
    this.renew = false;
    this.disconnect();
    this.connect().catch((err) => this.fail(err.message));
  }
  finishTools(results, spoken) {
    if (spoken) {
      this.feedbackUntil = performance.now() + 6000;
      results = results.map((r, i) =>
        i !== 0
          ? r
          : {
              ...r,
              response: {
                ...r.response,
                instruction: asksProfile(r.response.output)
                  ? "Nothing was opened yet. In the user's language say how many profiles there are, name every one with its number and ask which one they want. No further actions or tool calls until they answer."
                  : "Desktop control has ended. In the user's language say only one short result or clarification question. No further actions or tool calls.",
              },
            },
      );
    }
    for (const message of this.wire.results(results, null, !spoken))
      this.send(message);
  }
  async localDesktop(turn, calls) {
    if (
      this.turn !== turn ||
      turn.pending ||
      turn.rounds ||
      turn.controller.signal.aborted
    )
      return;
    if (this.direct && this.streaming && turn.heard?.trim())
      this.localReceipt = {
        until: performance.now() + 6000,
        phrase: turn.heard.trim(),
      };
    turn.pending = new Set(calls.map((c) => c.id));
    turn.toolTurn = this.direct;
    turn.rounds += Math.max(1, calls.length);
    for (const id of turn.pending) this.seen.add(id);
    this.deadline(turn);
    let output;
    let failed = false;
    try {
      if (
        (["target", "scroll", "browser_control"].includes(turn.desktop.kind) ||
          ["target", "scroll", "browser_control"].includes(
            turn.desktop.steps?.[0]?.kind,
          )) &&
        turn.foreground &&
        this.activeTarget?.("active") !== turn.foreground
      )
        throw Error("The active window changed. Which window should I use?");
      if (turn.desktop.kind === "scroll" && !this.performDesktop) {
        output = await this.act(
          validate([{ action: "scroll", dy: turn.desktop.dy }]),
        );
        if (
          failedStep.test(output || "") ||
          /No visible change/i.test(output || "")
        )
          failed = true;
      } else output = await this.performDesktop(turn.desktop);
      if (!output) throw Error("I couldn't verify that action.");
    } catch (error) {
      failed = true;
      output = error.message || "Could not complete that request.";
    }
    if (this.turn !== turn) return;
    if (
      output === require("./task-plan").unresolved &&
      turn.desktop.kind === "target" &&
      turn.desktop.gesture !== "move"
    )
      return this.takeOver(turn, calls);
    const recall =
      ["recall", "answer"].includes(turn.desktop.kind) ||
      (turn.desktop.kind === "studio" && turn.desktop.op !== "run");
    const verified = !failed && !require("./task-plan").uncertain(output);
    const question = asksProfile(output);
    const spoken =
      calls.length &&
      !recall &&
      (verified || question) &&
      this.streaming &&
      !turn.audible &&
      this.liveFeedback?.();
    if (calls.length)
      this.finishTools(
        calls.map((c, i) => ({
          id: c.id,
          name: c.name,
          response: {
            output: i
              ? "Handled by the first action."
              : recall
                ? "Local memory lookup handled on the device."
                : output,
          },
        })),
        spoken,
      );
    if (!spoken && verified && this.streaming && !turn.audible)
      this.acknowledge?.();
    this.turn = null;
    turn.controller.abort();
    clearTimeout(this.timer);
    this.done(
      output,
      question ||
        (recall &&
          !failed &&
          !turn.desktop.also &&
          !output.startsWith("I don't have"))
        ? "reply"
        : verified
          ? "done"
          : "note",
    );
    this.renewIfIdle();
  }
  // The quick lookup by name found nothing and clicked nothing. The model sees
  // the page, so it does the request instead of asking which button to use.
  async takeOver(turn, calls) {
    const wanted = turn.desktop;
    turn.desktop = null;
    // Nothing was handled here after all, so the model's next action counts.
    this.localReceipt = null;
    turn.preparing = true;
    const data = await this.screen.update(this.direct);
    if (this.turn !== turn) return;
    const hint = this.observe && (await this.observe(this.screen.previous));
    if (this.turn !== turn) return;
    turn.preparing = false;
    turn.pending = null;
    turn.reply = "";
    // Without a call, the model's own turn is over already.
    turn.toolTurn = this.direct && !!calls.length;
    this.deadline(turn);
    const output =
      "Nothing was clicked yet: no control is called exactly " +
      JSON.stringify(wanted.label) +
      ". Look at the screenshot and do it yourself with desktop. A switch or button often has no name of its own and belongs to the card or row whose title matches, even if speech spelled it a little differently. Scroll if it is not in view. Ask only if two things really fit. The user's request: " +
      JSON.stringify(turn.heard || turn.asked || "") +
      (hint ? "\n" + hint : "");
    for (const message of calls.length
      ? this.wire.results(
          calls.map((c, i) => ({
            id: c.id,
            name: c.name,
            response: { output: i ? "Not run." : output },
          })),
          data,
        )
      : this.wire.text(output, data))
      this.send(message);
  }
  async execute(turn, calls) {
    // Replayed packets can contain both a completed call and a new one.
    // Never treat a partially replayed group as a fresh plan.
    const replay = calls.filter((c) => this.seen.has(c.id));
    if (replay.length === calls.length) return;
    const single = !!(
      turn.desktop ||
      turn.builtin ||
      turn.target ||
      turn.possibleLaunch
    );
    if (single && turn.pending) return;
    // A call that overlaps a running one, or one past the step limit, is
    // answered as skipped. Closing the session would end hands-free voice.
    if (turn.pending || turn.rounds + calls.length > 40) {
      const fresh = calls.filter((c) => typeof c.id === "string" && c.id);
      for (const c of fresh) this.seen.add(c.id);
      const output = turn.pending
        ? "Skipped: another action is still running. Wait for its result."
        : "Stopped after many steps. Tell the user in one short sentence what is left.";
      if (fresh.length)
        for (const message of this.wire.results(
          fresh.map((c) => ({
            id: c.id,
            name: "desktop",
            response: { output },
          })),
          null,
          true,
        ))
          this.send(message);
      if (turn.pending) return;
      this.turn = null;
      turn.controller.abort();
      clearTimeout(this.timer);
      this.done("Stopped after many steps. Say continue to go on.");
      this.renewIfIdle();
      return;
    }
    const ids = new Set();
    for (const c of calls) {
      if (
        c.name !== "desktop" ||
        typeof c.id !== "string" ||
        !c.id ||
        ids.has(c.id)
      )
        throw Error("Invalid Gemini Live tool call.");
      ids.add(c.id);
    }
    const decline = (message) => {
      for (const id of ids) this.seen.add(id);
      const answers = calls.map((c) => ({
        id: c.id,
        name: c.name,
        response: { output: "No input sent. " + message },
      }));
      this.finishTools(answers, this.streaming && this.liveFeedback?.());
      this.turn = null;
      turn.controller.abort();
      clearTimeout(this.timer);
      this.done(message);
      this.renewIfIdle();
    };
    if (turn.declined) return decline("No action taken.");
    if (replay.length)
      return decline(
        "Part of this request already ran. Check the result before continuing.",
      );
    if (turn.desktop) return this.localDesktop(turn, calls);
    if (turn.possibleLaunch) {
      const first = calls[0]?.args?.steps?.[0];
      const named =
        first?.action === "open" &&
        typeof first.text === "string" &&
        local("open " + first.text, this.language);
      if (
        !named ||
        named.action !== "open" ||
        named.text !== turn.possibleLaunch.text
      )
        return decline("Which app should I open?");
      turn.builtin = turn.possibleLaunch;
      turn.launch = { step: turn.builtin };
    }
    const opening = !turn.rounds && turn.launch;
    const proposed = (c) => {
      // The exact user-named app is authoritative. An early click, Win+R,
      // or an invalid app alias must not reach the pre-launch desktop.
      if (opening) return validate([opening.step]);
      if (turn.builtin?.action === "scroll") return validate([turn.builtin]);
      if (turn.builtin?.action === "close_tab") return validate([turn.builtin]);
      if (windowOps.includes(turn.builtin?.action))
        return validate([turn.builtin]);
      return validate(c.args?.steps);
    };
    let batches;
    try {
      batches = calls.map(proposed);
    } catch (error) {
      if (
        error.message === "Unsupported action" &&
        calls.some((c) =>
          c.args?.steps?.some?.((s) =>
            ["drag", "move_window", "snap_window"].includes(s?.action),
          ),
        )
      )
        return decline("Which window should I move, and to which side?");
      if (!error.badStep) throw error;
      if (error.message === "Unsupported window target")
        return decline(
          "Which window should I use? Bring it to the front and say ‘this window’.",
        );
      // Reject the whole group before input. Give the model one chance to
      // pick a visible control or clarify, without disconnecting the mic.
      const known = /^Unsupported (app|shortcut)$/.test(error.message);
      if (turn.rejectedTool)
        return decline(
          {
            "Unsupported app": "What is the app called in the Start menu?",
            "Unsupported shortcut": "Which button or menu should I use?",
            "Invalid window name": "Which window should I switch to?",
          }[error.message] ||
            "I couldn’t work out that step. What should I do?",
        );
      turn.rejectedTool = true;
      turn.rounds += calls.length;
      turn.toolTurn = this.direct;
      for (const id of ids) this.seen.add(id);
      const output = known
        ? "No input was sent. Use the exact supported app name or click the matching visible control instead. Do not use Run or type shell commands. If the target is ambiguous, ask one short question."
        : "No input was sent, because a step was wrong: " +
          error.message +
          ". Look at the screenshot, correct that step and send the steps again. For focus put words from the window's title in text. If something is unclear, ask one short question.";
      const results = calls.map((c) => ({
        id: c.id,
        name: c.name,
        response: { output },
      }));
      if (!this.screen.previous?.startsWith(jpeg))
        return decline("Which app or control should I use?");
      for (const msg of this.wire.results(
        results,
        this.screen.previous.slice(jpeg.length),
      ))
        this.send(msg);
      this.deadline(turn);
      return;
    }
    if (!this.screen.previous && this.streaming && this.screen.reading) {
      await this.screen.reading;
      if (this.turn !== turn || turn.pending) return;
    }
    if (!this.screen.previous)
      throw Error("Waiting for a screen image. Retry your request.");
    if (single) {
      const first = batches[0][0];
      if (turn.builtin) {
        // Use the named window instead of sending a shortcut to the wrong app.
        const windowOp = windowOps.includes(turn.builtin.action);
        if (
          first.action !== turn.builtin.action &&
          !(
            turn.builtin.action === "save_screenshot" &&
            first.action === "copy_region"
          ) &&
          !(windowOp && ["click", "press", "move"].includes(first.action))
        )
          return decline("I didn’t get that right. Can you say it again?");
        batches[0] = validate([turn.builtin]);
      } else if (!["label", "box"].includes(first.action)) {
        return decline("I didn’t find that. What should I point at?");
      } else batches[0] = [first];
    }
    // Live providers can retry an action with a new call ID before the
    // updated screen arrives. Don't apply an identical input twice.
    const previous = turn.previous || [];
    const actions = batches.filter((steps) =>
      steps.some((s) => s.action !== "wait"),
    );
    // Scrolling on, or the next arrow of a list of dates, is the same input
    // again on purpose. Allow it only once the model has seen that the last one
    // changed the screen, and never for typing or anything with an effect.
    const onwards = (steps) =>
      turn.progressAt &&
      performance.now() - turn.progressAt > 600 &&
      steps.every(
        (s) =>
          ["scroll", "click", "wait"].includes(s.action) &&
          (!s.effect || s.effect === "none"),
      );
    const repeated = (steps) =>
      !onwards(steps) &&
      previous.some((sent) => isDeepStrictEqual(sent, steps));
    const repeat = actions.length > 0 && actions.every(repeated);
    if (repeat && turn.skipped) {
      this.turn = null;
      clearTimeout(this.timer);
      this.done("Paused a repeated action. Ask to continue.");
      this.renewIfIdle();
      return;
    }
    // Only remember dispatched actions. A wait or a skipped sibling in
    // a response must not reset protection against replay.
    const dispatched = [];
    if (actions.length) turn.skipped = repeat;
    turn.pending = ids;
    turn.toolTurn = this.direct;
    turn.rounds += calls.length;
    for (const id of ids) this.seen.add(id);
    const results = [];
    try {
      // Live audio has no initial text turn. Keep the first lookup local.
      if (!turn.observed && this.observe) {
        await this.observe(this.screen.previous, false);
        if (this.turn !== turn) return;
        turn.observed = true;
      }
      let needsScreen = false;
      for (const [i, steps] of batches.entries()) {
        if (needsScreen && !single) {
          results.push({
            id: calls[i].id,
            name: "desktop",
            response: {
              output:
                "Skipped. Inspect the current screen before continuing this task.",
            },
          });
          continue;
        }
        const duplicate = dispatched.some((earlier) =>
          isDeepStrictEqual(earlier, steps),
        );
        const skip = repeated(steps) || duplicate || (i > 0 && single);
        let input = steps;
        // "This window" after a verified launch refers to the new window.
        // For a standalone command it refers to the foreground at speech time.
        const expected = turn.launchWindow ?? turn.foreground;
        if (
          !skip &&
          expected !== undefined &&
          input.some(
            (s) => s.text === "active" && windowOps.includes(s.action),
          ) &&
          (!expected || expected !== this.activeTarget("active"))
        )
          return decline(
            "The active window changed. Which window should I use?",
          );
        if (!skip && turn.target && turn.reading) {
          const point = await turn.reading;
          if (this.turn !== turn) return;
          if (point)
            input = validate([
              { action: "label", text: turn.target, ...point },
            ]);
        }
        if (
          !skip &&
          turn.remaining &&
          turn.launchWindow !== undefined &&
          input.some((s) => !["wait", "open", "focus"].includes(s.action)) &&
          (!turn.launchWindow ||
            this.activeTarget(turn.launch.step.text) !== turn.launchWindow)
        ) {
          return decline(
            "The target window changed. Which window should I continue in?",
          );
        }
        if (!skip && steps.some((s) => s.action !== "wait")) {
          dispatched.push(steps);
          turn.previous = dispatched;
        }
        let output = skip
          ? "This action already ran. The duplicate was skipped. Look at the new screen. Go on with the next part of the request, or stop if it is done."
          : await this.act(input);
        if (this.turn !== turn) return;
        // Which Chrome profile is for the person to say. Nothing else happens
        // until they answer.
        if (asksProfile(output)) {
          results.push({
            id: calls[i].id,
            name: "desktop",
            response: { output },
          });
          for (const c of calls.slice(i + 1))
            results.push({
              id: c.id,
              name: "desktop",
              response: { output: "Skipped. Wait for the user's answer." },
            });
          this.finishTools(results, this.streaming && !!this.liveFeedback?.());
          this.turn = null;
          turn.controller.abort();
          clearTimeout(this.timer);
          // "Open Chrome" alone is finished by the answer itself.
          this.wait(turn, !single && output.split("\n")[0]);
          this.done(output.split("\n")[0], "reply");
          this.renewIfIdle();
          return;
        }
        const failed = failedStep.test(output || "");
        if (turn.afterLaunch && !skip && !failed) {
          if (this.activeTarget?.(opening.step.text) == null)
            output =
              "Could not verify the opened window. Which window should I move?";
          else output = await this.act(validate([turn.afterLaunch]));
          if (this.turn !== turn) return;
        } else if (opening?.remaining && !turn.afterLaunch && !failed) {
          turn.remaining = opening.remaining;
          turn.launchWindow = this.activeTarget?.(opening.step.text);
          output =
            (output || "App action sent.") +
            "\nOnly the launch was attempted. Check that " +
            opening.step.text +
            " is ready. Use the new image to continue all remaining steps of the user's request: " +
            JSON.stringify(turn.remaining);
        } else if (
          !skip &&
          !failed &&
          !String(output || "").includes(missedClick) &&
          input.some((s) => !["wait", "move"].includes(s.action))
        ) {
          turn.remaining = null;
        }
        const missed =
          typeof output === "string" && output.includes(missedClick);
        if (
          !skip &&
          input.some(
            (step) =>
              !["wait", "label", "box", "line", "recall"].includes(step.action),
          )
        ) {
          turn.attempted = true;
          const last = input.findLast((step) => step.action !== "wait");
          turn.last = last.action;
          turn.lastEffect = last.effect;
          turn.unconfirmed =
            missed ||
            failed ||
            /No visible change|Nothing was sent|could not be confirmed|typing stopped|key was not sent/i.test(
              output || "",
            )
              ? "I couldn't confirm that action. Check the screen before trying again."
              : null;
        } else if (
          !turn.attempted &&
          turn.command &&
          input.every((step) => step.action === "wait")
        ) {
          turn.unconfirmed =
            "No desktop action was sent. Please repeat the command.";
        }
        // A moved button can have the same label on the refreshed screen.
        // Only a single unsent click can be reissued, never a partial batch.
        if (
          missed &&
          batches.length === 1 &&
          input.length === 1 &&
          input[0].action.includes("click") &&
          !turn.retriedMiss
        ) {
          turn.previous = null;
          turn.retriedMiss = true;
        }
        needsScreen =
          missed ||
          failed ||
          skip ||
          /No visible change|Remaining actions were skipped|Nothing was sent|could not be confirmed|typing stopped|key was not sent/i.test(
            output || "",
          ) ||
          input.some(
            (s) =>
              [
                "open",
                "focus",
                "gmail_compose",
                "select_file",
                "attach_file",
              ].includes(s.action) ||
              (s.action === "save_screenshot" && s.text === "choose") ||
              s.effect === "send",
          );
        if (this.turn !== turn) return;
        if (turn.resume && !turn.resumed) {
          turn.resumed = true;
          output = (output || "Executed") + "\n" + goOn(turn.resume);
        }
        results.push({
          id: calls[i].id,
          name: "desktop",
          response: { output: output || "Executed" },
        });
      }
      // A verified local action is finished. Don't hold up the next spoken
      // request while an optional spoken acknowledgement is generated.
      if (single) {
        const spoken =
          !turn.unconfirmed &&
          this.streaming &&
          this.liveFeedback?.() &&
          !turn.audible &&
          (turn.builtin?.action === "open" ||
            windowOps.includes(turn.builtin?.action));
        this.finishTools(results, spoken);
        this.turn = null;
        turn.controller.abort();
        clearTimeout(this.timer);
        const output = results[0].response.output;
        if (failedStep.test(output) || turn.unconfirmed) {
          this.done(
            failedStep.test(output)
              ? output
                  .split(" Look at the new screenshot")[0]
                  .replace(/^The close_tab step did not work: /, "")
              : turn.unconfirmed,
            "note",
          );
          this.renewIfIdle();
          return;
        }
        if (this.streaming && !turn.audible && !spoken) this.acknowledge?.();
        this.done(
          turn.target
            ? "Marked · " + turn.target
            : turn.afterLaunch ||
                windowOps.includes(turn.builtin?.action) ||
                [
                  "close_tab",
                  "save_screenshot",
                  "select_file",
                  "attach_file",
                ].includes(turn.builtin?.action)
              ? results[0].response.output
              : "Done",
        );
        this.renewIfIdle();
        return;
      }
      this.arm();
      const data = await this.screen.update(this.direct);
      if (this.turn !== turn) return;
      const hint = this.observe && (await this.observe(this.screen.previous));
      if (this.turn !== turn) return;
      if (hint) results.at(-1).response.output += "\n" + hint;
      turn.pending = null;
      this.deadline(turn);
      turn.progressAt = results.every((r) =>
        r.response.output.includes("The screen changed."),
      )
        ? performance.now()
        : 0;
      for (const message of this.wire.results(results, data))
        this.send(message);
    } catch (e) {
      if (this.turn === turn) throw e;
    }
  }
  barge() {
    this.collecting = false;
    this.feedbackUntil = 0;
    this.stopAudio?.();
    if (!this.turn) return;
    this.turn.controller.abort();
    this.turn = null;
    clearTimeout(this.timer);
    this.cancel();
    this.done("Listening…");
  }
  interrupt() {
    this.collecting = false;
    this.feedbackUntil = 0;
    this.stopAudio?.();
    this.turn?.controller.abort();
    this.cancel();
    if (this.turn || this.speaking) {
      this.turn = null;
      this.speaking = false;
      this.handle = null;
      this.disconnect();
      if (this.streaming) this.connect().catch((e) => this.fail(e.message));
    }
  }
  disconnect({ keepDeadline = false } = {}) {
    this.localReceipt = null;
    this.collecting = false;
    this.feedbackUntil = 0;
    this.inputRun = 0;
    this.quietBlocks = null;
    clearTimeout(this.timeout);
    if (!keepDeadline) clearTimeout(this.timer);
    this.screen?.close();
    this.screen = null;
    this.ready = false;
    this.connection = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.finishConnect?.();
    this.finishConnect = null;
  }
  close() {
    this.stopAudio?.();
    this.turn?.controller.abort();
    this.closed = true;
    this.turn = null;
    this.disconnect();
    this.handle = null;
  }
  fail(message) {
    if (this.closed) return;
    this.close();
    this.error(message);
  }
}
module.exports = { Gemini };
