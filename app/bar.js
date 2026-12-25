const $ = (id) => document.getElementById(id);
const input = $("prompt");
const panel = $("bar");
const wave = new Wave($("wave"));
const potato = new LivingPotato($("face"));
$("hideBar").append(draw("close"));
$("hideBar").onclick = () => sky.send("hide");
const barHint = $("barHint");
const grip = $("grip");
let hintTimer;

let prefs,
  // What the bar is doing. Only the main process changes it, except for a
  // voice session that is starting here.
  mode = "idle",
  said = "",
  hint = "",
  // The island rests without a text box. The pencil shows it, or typing does.
  // Without Hey Potato, on other systems, the text box is always there.
  box,
  wake = "off",
  voice = false,
  // One tap on Space mutes Potato while it listens.
  muted = false,
  audioReady = false,
  busy = false,
  stream,
  context,
  audioTimer,
  doneTimer,
  recordTimer,
  recorder,
  display,
  opening,
  displayVersion = 0,
  version = 0;
const video = document.createElement("video");
video.muted = true;

// The window is transparent, so it must never be larger than what is drawn.
// Grow it before the bar grows and shrink it after, or the edges are cut off.
let size = { width: 240, height: 42 }, // The window opens this small.
  shrink;
// How big the island is while it rests, and whether that is being changed.
let resting = { width: 300, height: 101 },
  grown = 0,
  sizing = false,
  // Settings shows the island itself above its sliders.
  measuring = false,
  sizingTimer;
function setIsland({ width, height }) {
  resting = { width, height };
  shape();
}
// A big island would hide the app Potato works in, and leave no room for a
// page below it. It folds to this for as long as that lasts.
const folded = { width: 440, height: 160 };
function islandNow() {
  const opened = !measuring && (!$("sheet").hidden || !$("settings").hidden);
  const small = opened || ["working", "recording", "paused"].includes(mode);
  // On a smaller screen than it was made for, it fills that screen.
  const { width, height } = prefs?.islandSizes || {};
  return {
    width: Math.min(
      resting.width,
      width?.most ?? Infinity,
      small ? Math.max(folded.width, opened ? 600 : 0) : Infinity,
    ),
    height: Math.min(
      resting.height,
      height?.most ?? Infinity,
      small ? folded.height : Infinity,
    ),
  };
}
let shaped = "";
function shape() {
  if (!prefs?.islandSizes) return;
  const { width, height } = islandNow();
  const key = width + " " + height;
  if (key === shaped) return;
  shaped = key;
  // Potato's row and the buttons share the height. Words grow with both. The
  // buttons stop at a size that is easy to hit, and Potato takes the rest.
  const more = (height - 101) / 2;
  const button = Math.min(84, 34 + more);
  const row = height - 23 - button;
  const tall = row > 150;
  grown = Math.max(0, Math.min(more / 5, (width - 300) / 20, tall ? 28 : 20));
  panel.classList.toggle("tall", tall);
  panel.style.setProperty("--row", row + "px");
  panel.style.setProperty("--key", button + "px");
  panel.style.setProperty("--grow", grown + "px");
  panel.style.setProperty(
    "--face",
    Math.round(tall ? Math.min(260, row * 0.5, width * 0.5) : row - 2) + "px",
  );
}
// Follow the hand at once, without the usual motion.
function sizeTo(width, height) {
  const within = (value, { least, most }) =>
    Math.round(Math.min(most, Math.max(least, value)));
  const limits = prefs.islandSizes;
  sizing = true;
  panel.classList.add("sizing");
  clearTimeout(sizingTimer);
  sizingTimer = setTimeout(sized, 600);
  setIsland({
    width: within(width, limits.width),
    height: within(height, limits.height),
  });
  fit();
}
function sized() {
  clearTimeout(sizingTimer);
  sizing = false;
  panel.classList.remove("sizing");
}
function saveIsland() {
  sized();
  return sky.invoke("set", "island", resting).then(applyPrefs);
}
const measure = document.createElement("canvas").getContext("2d");
function boxOpen() {
  return !!input.value || (box ?? prefs?.platform !== "win32");
}
function wantedWidth() {
  shape();
  const now = islandNow();
  if (measuring) return now.width;
  if (!$("sheet").hidden || !$("settings").hidden)
    return Math.max(352, now.width);
  if (mode === "idle" && (!hint || input.value))
    return boxOpen() ? Math.max(380, now.width) : now.width;
  const style = getComputedStyle(input);
  measure.font = style.font || style.fontSize + " sans-serif";
  // Everything beside the words: Potato, the round buttons, the blocks.
  const extra =
    ({ idle: 158, listening: 233, paused: 90 }[mode] || (voice ? 165 : 125)) +
    (now.height - 101) / 2;
  const words = Math.ceil(
    measure.measureText(said || hint).width * (1 + grown / 15),
  );
  return Math.max(now.width, Math.min(440, words + extra));
}
function resize(width, height) {
  if (width === size.width && height === size.height) return;
  size = { width, height };
  sky.send("resize", width, height);
}
function shortcutHint(keys) {
  clearTimeout(hintTimer);
  if (!keys?.length) {
    if (barHint.hidden) return;
    barHint.hidden = true;
    // Immediately release the transparent strip under the bar to clicks.
    resize(size.width, drawn());
  } else {
    if (mode !== "idle" || !$("settings").hidden || !$("sheet").hidden) return;
    barHint.querySelector("kbd").textContent = keys.join(" + ");
    barHint.hidden = false;
    hintTimer = setTimeout(() => shortcutHint(null), 2000);
  }
  fit();
}
function drawn() {
  return panel.offsetHeight + barHint.offsetHeight;
}
function fit() {
  const width = wantedWidth();
  panel.style.width = width + "px";
  const height = drawn();
  if (!height) return;
  resize(Math.max(width, size.width), Math.max(height, size.height));
  clearTimeout(shrink);
  shrink = setTimeout(() => resize(width, drawn()), 430);
}
// The options, a reply or a page unrolls from the island and rolls back up.
// The window already has its full size, so nothing is cut off on the way.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const roll = { duration: 340, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" };
let tall = 0,
  rolling;
function unroll() {
  if (rolling) return;
  if (sizing) return void (tall = panel.offsetHeight);
  const before = tall;
  tall = panel.offsetHeight;
  const more = tall - before;
  // A line more or less, as in a growing answer, isn't worth a motion.
  if (!before || !tall || Math.abs(more) < 24 || calm.matches) return;
  if (more > 0) {
    const round = getComputedStyle(panel).borderRadius;
    panel.animate(
      [
        { clipPath: `inset(0 0 ${more}px 0 round ${round})` },
        { clipPath: `inset(0 0 0 0 round ${round})` },
      ],
      roll,
    );
    return;
  }
  rolling = panel.animate(
    [{ height: before + "px" }, { height: tall + "px" }],
    { ...roll, duration: 260 },
  );
  rolling.onfinish = () => {
    rolling = undefined;
    unroll();
  };
}
// Something opened while the island was still rolling up.
function openAgain() {
  if (!rolling || ($("sheet").hidden && $("settings").hidden)) return;
  tall = panel.offsetHeight;
  rolling.onfinish = null;
  rolling.cancel();
  rolling = undefined;
}
new ResizeObserver(() => {
  unroll();
  fit();
}).observe(panel);
// Long pages scroll inside the sheet, so the bar stays in reach.
function setRoom() {
  const room = Math.max(160, (screen.availHeight || 800) - 24);
  $("settings").style.maxHeight = room + "px";
  $("sheet").style.maxHeight = room - 140 + "px";
}
setRoom();

// Potato looks at the screen while it works on it, and while it tells about
// it. Otherwise it looks at the person.
let telling = false,
  spoken = false;
function face() {
  const speaking = spoken || replySources.size > 0;
  const answering = mode === "working" && said === tr("Answering");
  potato.watch(answering || speaking ? telling : busy || mode === "working");
}
function announce(text) {
  if ($("live").textContent !== text) $("live").textContent = text;
}
// A big button: its picture and its word.
function label(id, picture, text) {
  if ($(id).dataset.label === text) return;
  $(id).dataset.label = text;
  $(id).replaceChildren(draw(picture), h("span", null, tr(text)));
}
function refresh() {
  openAgain();
  const typed = !!input.value.trim();
  const idle = mode === "idle";
  const running = voice || busy || ["listening", "working"].includes(mode);
  const recording = mode === "recording";
  // Muted while listening: it says so in place of the voice.
  const quiet = muted && mode === "listening";
  const rest = idle && !boxOpen();
  panel.classList.toggle("rest", rest);
  panel.classList.toggle("listening", mode === "listening");
  panel.classList.toggle("heard", mode === "listening" && !!said);
  panel.classList.toggle("muted", quiet);
  input.hidden = !idle || rest;
  input.placeholder =
    !$("sheet").hidden && $("sheet").dataset.kind === "reply"
      ? tr("Ask a follow-up…")
      : hint || tr("Ask Potato…");
  $("words").hidden =
    (idle && !rest) || (mode === "listening" && !said && !quiet);
  $("words").textContent = quiet
    ? tr("Muted · Tap Space to unmute")
    : rest
      ? hint || tr("How can I help?")
      : said;
  panel.classList.toggle("working", busy || mode === "working");
  // Its potato says how to begin.
  $("face").title =
    rest && ["standby", "armed", "awake"].includes(wake)
      ? tr("Say “Hey Potato”")
      : "Potato";
  $("rec").hidden = !recording;
  const hearing = mode === "listening";
  $("wave").hidden = !hearing || quiet;
  // The corner can be pulled while nothing is open below the island.
  grip.hidden =
    !prefs?.islandSizes ||
    !rest ||
    running ||
    !(measuring || ($("settings").hidden && $("sheet").hidden));
  // The options open over listening and work without ending either.
  // Open, the same button at the same place folds them up again.
  const opened = !$("settings").hidden;
  $("tools").hidden =
    !!prefs?.wayland ||
    !(opened || (idle && !running) || hearing || (voice && mode === "working"));
  // Hiding the island ends everything, so it isn't offered during work.
  $("hideBar").hidden = mode === "working";
  const fold = opened ? "up" : "down";
  if ($("options").dataset.fold !== fold) {
    $("options").dataset.fold = fold;
    $("options").replaceChildren(draw(fold));
  }
  $("options").title = tr(opened ? "Hide options" : "Show options");
  $("options").setAttribute("aria-label", $("options").title);
  $("options").setAttribute("aria-expanded", String(opened));
  const open = idle && !rest;
  label("typing", open ? "close" : "pencil", open ? "Hide text box" : "Type");
  $("typing").hidden =
    typed || prefs?.platform !== "win32" || !((idle && !running) || hearing);
  $("carry").hidden = mode !== "paused";
  $("mark").hidden = !["working", "done"].includes(mode);
  $("mark").className = "st " + (mode === "done" ? "ok" : "go");
  $("stop").hidden = !(running || recording);
  // Typing works without a microphone. The button then sends what's written.
  const voiceOff = prefs?.wayland || prefs?.voice === false;
  $("go").hidden =
    running || recording || ["paused", "done"].includes(mode)
      ? true
      : voiceOff && !typed;
  label("go", typed ? "send" : "mic", typed ? "Send" : "Speak");
  label("stop", "stop", "Stop");
  // Only once the microphone is really on.
  $("mute").hidden = !(voice && audioReady && running);
  label("mute", muted ? "micOff" : "mic", muted ? "Unmute" : "Mute");
  face();
  if (mode === "listening" && !quiet) wave.start();
  else wave.stop();
  if (!idle || running || typed || !$("settings").hidden || !$("sheet").hidden)
    shortcutHint(null);
  fit();
}
function show(next, text = "") {
  clearTimeout(doneTimer);
  clearInterval(recordTimer);
  mode = next;
  said = text;
  hint = "";
  if (!["idle", "listening"].includes(next)) closeSheet();
  announce(next === "listening" ? tr("Listening") : text);
  refresh();
}
function closeSheet() {
  $("sheet").hidden = true;
  $("sheet").dataset.kind = "";
  $("sheet").replaceChildren();
}
function openSheet(kind, ...nodes) {
  if (!$("settings").hidden) closeSettings();
  $("sheet").replaceChildren(...nodes.filter(Boolean));
  $("sheet").dataset.kind = kind;
  $("sheet").hidden = false;
  $("sheet").scrollTop = 0;
  refresh();
}

// Replies are data. Only bold, lists and web addresses get any formatting.
function inline(text) {
  return text
    .split(/(\*\*[^*\n]+\*\*|https:\/\/[^\s<>"”)\]]+[^\s<>"”)\].,;:!?])/)
    .filter(Boolean)
    .map((part) =>
      part.startsWith("**") && part.endsWith("**") && part.length > 4
        ? h("b", null, part.slice(2, -2))
        : part.startsWith("https://")
          ? h(
              "a",
              {
                role: "link",
                tabindex: "0",
                onclick: () => sky.invoke("openLink", part).catch(fail),
                onkeydown: (e) => e.key === "Enter" && e.currentTarget.click(),
              },
              part,
            )
          : part,
    );
}
function reply(text) {
  const node = h(".reply", { tabindex: "0", dir: "auto", lang: input.lang });
  let list;
  for (const line of text.split("\n")) {
    const item = /^\s*(?:([-*•])|\d+[.)])\s+(.+)/.exec(line);
    if (item) {
      const kind = item[1] ? "ul" : "ol";
      if (list?.localName !== kind) node.append((list = h(kind)));
      list.append(h("li", null, ...inline(item[2])));
      continue;
    }
    list = null;
    const plain = line.trim().replace(/^#{1,6}\s+/, "");
    if (plain) node.append(h("p", null, ...inline(plain)));
  }
  return node;
}
// Keep the scroll container and unchanged paragraphs while the answer grows.
// Replacing the sheet on each update drops keyboard focus and text selection.
function showReply(text, left, right) {
  const next = reply(text);
  if (left || right) next.classList.add("sp2");
  if (left || right || $("sheet").querySelector(".reply ~ *"))
    return openSheet("reply", next, sheetButtons(left, right));
  const current = document.querySelector("#sheet .reply");
  if (!current) return openSheet("reply", next);
  const top = current.scrollTop;
  const focused = current.contains(document.activeElement);
  current.lang = next.lang;
  let index = 0;
  for (const child of [...next.children]) {
    const old = current.children[index++];
    if (!old) current.append(child);
    else if (!old.isEqualNode(child)) old.replaceWith(child);
  }
  while (current.children.length > index) current.lastChild.remove();
  if (focused && !current.contains(document.activeElement))
    current.focus({ preventScroll: true });
  current.scrollTop = top;
  refresh();
}
// The buttons under a problem, or under a reply that needs something first.
function sheetButtons(left, right) {
  const button = (kind, b) =>
    btn(kind, b.label, () => {
      closeSheet();
      refresh();
      if (b.act === "settings") openSettings(b.page);
      else if (b.act === "mic") sky.invoke("permissions", "mic").catch(fail);
      else sky.send("next", b.act);
    });
  const buttons = [left && button("sec", left), right && button("pri", right)];
  return (left || right) && two(...buttons.filter(Boolean));
}
// A problem or a decision. The main process sends the words and names the
// action behind each button. Nothing here can approve anything.
function notice({ title, text, left, right, progress }) {
  mode = "idle";
  said = "";
  openSheet(
    "notice",
    h("b.sh", null, title),
    h("p.sp2", { dir: "auto" }, text),
    progress !== undefined &&
      h(".prog", null, h("i", { style: `width:${progress}%` })),
    sheetButtons(left, right),
  );
  announce(title + ". " + text);
}
// Something to say when the bar has nothing else to show. It never covers a
// reply, a problem or Settings, and never interrupts listening.
let offered,
  settled = false;
function offer(data = offered) {
  offered = data;
  if (!data || !settled) return;
  if (voice || busy || starting !== undefined || mode !== "idle") return;
  if (!$("settings").hidden || !$("sheet").hidden || input.value.trim()) return;
  offered = undefined;
  notice(data);
  $("sheet").dataset.kind = "offer";
}
function fail(e) {
  notice({
    title: tr("That didn’t work"),
    text: tr(reason(e)),
    right: { label: tr("OK"), act: "dismiss" },
  });
}
function finish({ kind, text, left, right, notice: problem }) {
  clearTimeout(startErrorTimer);
  if (kind === "notice") return notice(problem);
  if (kind === "paused") return show("paused", text);
  if (kind === "missed" || kind === "note") {
    show("idle");
    hint = text;
    announce(text);
    doneTimer = setTimeout(() => {
      show(voice ? "listening" : "idle");
    }, 5000);
    return refresh();
  }
  if (kind === "reply") {
    show(voice ? "listening" : "idle");
    showReply(text, left, right);
    return announce(text);
  }
  show("done", text);
  doneTimer = setTimeout(() => {
    if (mode === "done") show(voice ? "listening" : "idle");
  }, 2000);
}

$("typing").onclick = () => {
  if (voice) sky.send("stop");
  box = !!voice || !boxOpen();
  refresh();
  if (box) input.focus();
};
input.oninput = () => {
  refresh();
  if (!prefs?.wayland && input.value.length === 1) sky.send("warm");
};
function release() {
  version++;
  releaseDisplay();
}
function releaseDisplay() {
  displayVersion++;
  if (recorder?.state === "recording") recorder.stop();
  display?.getTracks().forEach((t) => t.stop());
  display = null;
  video.srcObject = null;
  frameCanvas.width = 0;
  opening = null;
}
// Play adjacent PCM chunks on one clock. The browser resamples output to
// the context rate. Only the microphone source is wired into the worklet.
const replySources = new Set();
let nextReply = 0,
  tempo = 1,
  ears;
// What is being heard right now shapes Potato's mouth, frame by frame.
function lips() {
  if (ears) return;
  const samples = new Float32Array(512),
    bins = new Uint8Array(256);
  const step = () => {
    if (!replySources.size || !ears) {
      ears?.disconnect();
      ears = null;
      potato.speak(0);
      return face();
    }
    ears.getFloatTimeDomainData(samples);
    ears.getByteFrequencyData(bins);
    potato.speak(...shape(samples, bins));
    requestAnimationFrame(step);
  };
  ears = context.createAnalyser();
  ears.fftSize = 512;
  ears.smoothingTimeConstant = 0.4;
  ears.connect(context.destination);
  requestAnimationFrame(step);
  face();
}
function stopReplyAudio() {
  for (const source of replySources) {
    source.stop();
    source.disconnect();
  }
  replySources.clear();
  nextReply = 0;
}
function playReply(bytes) {
  if (
    !voice ||
    !context ||
    mode === "waiting" ||
    !bytes?.byteLength ||
    bytes.byteLength % 2 ||
    nextReply > context.currentTime + 20
  )
    return;
  const pcm = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const buffer = context.createBuffer(1, bytes.byteLength / 2, 24000);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++)
    samples[i] = pcm.getInt16(i * 2, true) / 32768;
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = tempo;
  lips();
  source.connect(ears);
  source.onended = () => {
    replySources.delete(source);
    source.disconnect();
  };
  replySources.add(source);
  const start = Math.max(context.currentTime + 0.025, nextReply);
  source.start(start);
  nextReply = start + buffer.duration / tempo;
}
function reset() {
  stopReplyAudio();
  if ($("sheet").dataset.kind === "quiet-input") closeSheet();
  release();
  clearTimeout(audioTimer);
  context?.close();
  context = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  voice = audioReady = busy = muted = false;
  if (!["idle", "done", "paused"].includes(mode)) show("idle");
  refresh();
}
async function startVoice(automatic) {
  const v = version;
  const session = await sky.invoke("voice", automatic);
  if (v !== version || !session) return;
  tempo = session.tempo || 1;
  voice = true;
  show("working", tr("Starting voice…"));
  let mic;
  function audioFailed(why = "microphone") {
    if (v !== version) return;
    sky.send("stop", why);
    // Drop queued audio and release capture before the main process replies.
    reset();
  }
  const active = () => voice && v === version;
  audioTimer = setTimeout(() => audioFailed("mic-timeout"), 20000);
  try {
    mic = await openMicrophoneInput(session.micDevice, active);
  } catch (error) {
    return audioFailed("mic-" + micIssue(error));
  }
  if (!active()) {
    mic?.getTracks().forEach((track) => track.stop());
    return;
  }
  clearTimeout(audioTimer);
  stream = mic;
  const track = mic.getAudioTracks()[0];
  if (!track || track.readyState === "ended") return audioFailed();
  track.onended = () => audioFailed();
  // Even complete silence produces a block every 20 ms. Start the deadline
  // after permission is granted, and avoid scheduling a timer per block.
  let lastBlock = performance.now();
  function checkAudio() {
    if (v !== version) return;
    const remaining = 5000 - (performance.now() - lastBlock);
    if (remaining <= 0) return audioFailed();
    audioTimer = setTimeout(checkAudio, remaining);
  }
  checkAudio();
  const rate = session.rate || 24000;
  let quiet = 0,
    audible = 0,
    checked = false;
  function checkInput(data) {
    if (checked || muted || mode !== "listening" || session.capture === false)
      return;
    const power = micPower(data);
    if (power >= 0.004) {
      if (++audible >= 4) {
        checked = true;
        if ($("sheet").dataset.kind === "quiet-input") {
          closeSheet();
          refresh();
        }
      }
      return;
    }
    // 300 quiet 20 ms frames without a usable signal. Don't end a
    // session just because the person is taking time to speak.
    if (++quiet !== 300 || !$("settings").hidden || !$("sheet").hidden) return;
    const msg =
      "No clear sound from " + (track.label || "this microphone") + ".";
    openSheet(
      "quiet-input",
      h("p.sp2", null, msg),
      two(
        btn("sec", "Keep listening", () => {
          closeSheet();
          refresh();
        }),
        btn("pri", "Check input", () => {
          sky.send("next", "micInput");
        }),
      ),
    );
    announce(msg);
  }
  function receive(data) {
    if (data?.byteLength !== rate / 25) return audioFailed();
    lastBlock = performance.now();
    if (!audioReady) {
      audioReady = true;
      show("listening");
    }
    checkInput(data);
    wave.set(muted ? 0 : loudness(data));
    sky.send("audio", data);
  }
  try {
    context = new AudioContext({ sampleRate: rate });
    await startMicPcm(context, mic, active, receive, audioFailed);
  } catch {
    return audioFailed();
  }
  if (v === version && session.capture) await capture();
}
$("command").onsubmit = async (e) => {
  e.preventDefault();
  if (input.value.trim()) {
    clearTimeout(startErrorTimer);
    closeSheet();
    sky.send("command", input.value);
    input.value = "";
    refresh();
  } else if (prefs?.wayland || prefs?.voice === false) return;
  else if (voice) sky.send("stop");
  else await beginVoice();
};
// A second press while voice is still connecting would open another
// microphone that Stop never releases.
let starting;
// Stop clears the bar before a startup error shows. Only a new message or
// request may replace that error.
let startErrorTimer;
async function beginVoice(automatic = false) {
  if (starting === version) return;
  clearTimeout(startErrorTimer);
  if ($("sheet").dataset.kind === "offer") closeSheet();
  const requested = (starting = version);
  try {
    await startVoice(automatic);
  } catch (e) {
    // Stop can close the AudioContext while addModule is still loading.
    // A cancelled start must never shut down the next recording.
    if (requested !== version) return;
    sky.send("stop");
    startErrorTimer = setTimeout(() => fail(e), 60);
  } finally {
    if (starting === requested) starting = undefined;
  }
}
$("stop").onclick = () => sky.send("stop");
$("mute").onclick = () => sky.send("mute", !muted);
$("carry").onclick = () => sky.send("next", "carry");
// With the island in front, starting to type opens the text box.
function startTyping(e) {
  if (e.key?.length !== 1 || e.key === " ") return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (mode !== "idle" || boxOpen() || !$("settings").hidden) return;
  box = true;
  refresh();
  input.focus();
}
document.onkeydown = (e) => {
  startTyping(e);
  if (e.isComposing || e.key !== "Escape") return;
  if (!$("settings").hidden) settingsBack();
  else if (!$("sheet").hidden) {
    const { kind } = $("sheet").dataset;
    if (kind === "notice") sky.send("next", "dismiss");
    if (kind === "offer") sky.send("next", "daily:later");
    closeSheet();
    refresh();
  } else if (mode === "idle") sky.send("hide");
};
// Hold the island anywhere and move it, also by a button. A press that stays
// in place is still a click. Text, sliders and the color field keep their own.
const holds = "input, textarea, select, .reply, .shades";
let held;
// The island keeps its middle, so it grows on both sides as the corner moves.
grip.onpointerdown = (e) => {
  if (e.button) return;
  e.stopPropagation();
  grip.setPointerCapture(e.pointerId);
  const from = { x: e.screenX, y: e.screenY, ...resting };
  grip.onpointermove = (to) =>
    sizeTo(
      from.width + (to.screenX - from.x) * 2,
      from.height + to.screenY - from.y,
    );
  grip.onlostpointercapture = () => {
    grip.onpointermove = grip.onlostpointercapture = null;
    if (resting.width !== from.width || resting.height !== from.height)
      saveIsland().catch(fail);
  };
};
panel.onpointerdown = (e) => {
  held = undefined;
  if (e.button || e.target.closest(holds)) return;
  // A press on the scroll bar of a page scrolls it.
  if (e.offsetX > e.target.clientWidth && e.target.clientWidth) return;
  held = { x: e.screenX, y: e.screenY };
};
panel.onpointermove = (e) => {
  if (!held || held.moving) return;
  if (!(e.buttons & 1)) return (held = undefined);
  if (Math.hypot(e.screenX - held.x, e.screenY - held.y) < 5) return;
  panel.setPointerCapture(e.pointerId);
  panel.classList.add("dragging");
  sky.send("drag", { x: e.screenX - held.x, y: e.screenY - held.y });
  held.moving = true;
};
panel.onpointerup = () => {
  if (!held?.moving) held = undefined;
};
panel.onlostpointercapture = () => {
  if (!held?.moving) return;
  panel.classList.remove("dragging");
  sky.send("drag");
  // Letting go is not a click on what was held.
  setTimeout(() => (held = undefined));
};
panel.addEventListener?.(
  "click",
  (e) => {
    if (!held?.moving) return;
    e.preventDefault();
    e.stopPropagation();
  },
  true,
);
function capture() {
  if (opening) return opening;
  const v = displayVersion;
  opening = (async () => {
    const s = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 24 },
      audio: false,
    });
    if (v !== displayVersion) {
      s.getTracks().forEach((t) => t.stop());
      throw Error("Cancelled");
    }
    display = s;
    s.getVideoTracks()[0].onended = () => {
      if (s === display) sky.send("stop");
    };
    video.srcObject = s;
    await video.play();
  })();
  return opening;
}
const frameCanvas = document.createElement("canvas");
async function media(kind, arg, fresh = false) {
  if (fresh) {
    // Bind every GNOME recording to a new verified source. Leave the voice
    // session and any newer recording alone on failure or cancellation.
    releaseDisplay();
    const current = displayVersion;
    try {
      return await media(kind, arg);
    } finally {
      if (current === displayVersion) releaseDisplay();
    }
  }
  await capture();
  if (kind === "record") {
    const parts = [];
    const blob = await new Promise((resolve, reject) => {
      recorder = new MediaRecorder(display, { mimeType: "video/webm" });
      const current = recorder;
      current.ondataavailable = (e) => parts.push(e.data);
      current.onerror = () => reject(Error("Recording failed"));
      current.onstop = () => resolve(new Blob(parts));
      current.start();
      setTimeout(() => {
        if (current.state === "recording") current.stop();
      }, arg * 1000);
    });
    return blob.arrayBuffer();
  }
  const { videoWidth: w, videoHeight: h } = video;
  const c = kind === "crop" ? document.createElement("canvas") : frameCanvas;
  const r = kind === "crop" ? arg : { x: 0, y: 0, w: 1000, h: 1000 };
  const scale = kind === "crop" ? 1 : Math.min(1, 1440 / Math.max(w, h));
  const width = Math.max(1, Math.round(((w * r.w) / 1000) * scale));
  const height = Math.max(1, Math.round(((h * r.h) / 1000) * scale));
  if (c.width !== width) c.width = width;
  if (c.height !== height) c.height = height;
  c.getContext("2d").drawImage(
    video,
    (w * r.x) / 1000,
    (h * r.y) / 1000,
    (w * r.w) / 1000,
    (h * r.h) / 1000,
    0,
    0,
    c.width,
    c.height,
  );
  return kind === "crop" ? c.toDataURL() : c.toDataURL("image/jpeg", 0.78);
}
function record(seconds) {
  const started = performance.now();
  const clock = (s) =>
    Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  const tick = () => {
    said = tr("Recording, {now} of {total}", {
      now: clock(
        Math.min(seconds, Math.floor((performance.now() - started) / 1000)),
      ),
      total: clock(seconds),
    });
    refresh();
  };
  show("recording");
  tick();
  announce(said);
  recordTimer = setInterval(tick, 500);
}
sky.on("ui", async (name, data) => {
  switch (name) {
    case "hang":
      panel.classList.toggle("loose", !data);
      break;
    case "barHint":
      shortcutHint(data);
      break;
    case "prepare":
      closeSettings();
      closeSheet();
      input.focus();
      break;
    case "prefs":
      applyPrefs(data);
      break;
    case "open":
      openSettings(data);
      break;
    case "focus":
      if ($("settings").hidden) input.focus();
      break;
    case "wake":
      wake = data;
      refresh();
      break;
    case "draft":
      input.value = data;
      refresh();
      break;
    case "listen":
      if (!voice) beginVoice();
      break;
    case "voiceAudio":
      playReply(data);
      break;
    case "viseme":
      spoken = data !== null;
      potato.viseme(data);
      face();
      break;
    case "aboutScreen":
      telling = data;
      face();
      break;
    case "silence":
      stopReplyAudio();
      break;
    case "heard":
      if (voice && (mode === "working" || mode === "listening")) {
        said = data;
        refresh();
      }
      break;
    case "review":
      if (data) stopReplyAudio();
      // The question has its own window, right on top of the bar.
      if (data) show("waiting", tr("Waiting for you"));
      else if (mode === "waiting") show(voice ? "listening" : "working");
      break;
    case "status":
      clearTimeout(startErrorTimer);
      if (mode === "waiting" || mode === "recording") break;
      show("working", data);
      break;
    case "listening":
      if (voice) show("listening");
      break;
    case "muted":
      muted = !!data;
      if (muted && $("sheet").dataset.kind === "quiet-input") closeSheet();
      if (mode === "listening") announce(tr(muted ? "Muted" : "Listening"));
      refresh();
      break;
    case "answering": {
      clearTimeout(startErrorTimer);
      // A reply that is still being written.
      mode = "working";
      said = tr("Answering");
      showReply(data);
      face();
      break;
    }
    case "partial":
      if (mode === "listening") {
        said = data;
        refresh();
      }
      break;
    case "record":
      record(data);
      break;
    case "end":
      finish(data);
      break;
    case "busy":
      busy = data;
      if (!busy && ["working", "recording", "waiting"].includes(mode))
        show(voice ? "listening" : "idle");
      refresh();
      break;
    case "offer":
      offer(data);
      break;
    case "update":
      // Progress stays where it is. Closing it doesn't stop the download.
      if ($("sheet").dataset.kind === "update")
        $("sheet").querySelector(".prog i").style.width = data.percent + "%";
      else if (!data.percent) {
        notice({ ...data, progress: 0 });
        $("sheet").dataset.kind = "update";
      }
      break;
    case "reset":
      reset();
      break;
    case "release":
      release();
      break;
    case "cancel":
      stopReplyAudio();
      if (recorder?.state === "recording") recorder.stop();
      break;
    case "media":
      try {
        sky.send(
          "result",
          data.id,
          await media(data.kind, data.arg, data.fresh),
        );
      } catch (e) {
        sky.send("result", data.id, null, e.message);
      }
  }
});
