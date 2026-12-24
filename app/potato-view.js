const $ = (id) => document.getElementById(id),
  all = (q) => document.querySelectorAll(q);
// Fine line icons on a 24-unit grid, one path each.
const icons = {
  back: "M10.500 6 4.500 12l6 6M5 12h14.500",
  home: "M4 11.2 12 4.5l8 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19ZM9.5 20.5v-5a2.5 2.5 0 0 1 5 0v5",
  mic: "M12 3a3.2 3.2 0 0 1 3.2 3.2v4.6a3.2 3.2 0 0 1-6.4 0V6.2A3.2 3.2 0 0 1 12 3ZM5.8 11a6.2 6.2 0 0 0 12.4 0M12 17.2V21M9 21h6",
  link: "M7 9h10v3a5 5 0 0 1-10 0ZM9.5 9V4.5M14.5 9V4.5M12 17v4",
  tasks:
    "M6.5 5h11A1.5 1.5 0 0 1 19 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5v-12A1.5 1.5 0 0 1 6.5 5ZM8.5 12.5l2.5 2.5 4.5-5M9 3.2v3M15 3.2v3",
  clock: "M12 3.5a8.5 8.5 0 1 1 0 17a8.5 8.5 0 1 1 0-17ZM12 7.5V12l3 2",
  float: "M6 8.5h12a3.5 3.5 0 0 1 0 7H6a3.5 3.5 0 0 1 0-7ZM7 12h6",
  settings:
    "M10.4 5.5L10.8 3.1L13.2 3.1L13.6 5.5L15.5 6.3L17.5 4.8L19.2 6.5L17.7 8.5L18.5 10.4L20.9 10.8L20.9 13.2L18.5 13.6L17.7 15.5L19.2 17.5L17.5 19.2L15.5 17.7L13.6 18.5L13.2 20.9L10.8 20.9L10.4 18.5L8.5 17.7L6.5 19.2L4.8 17.5L6.3 15.5L5.5 13.6L3.1 13.2L3.1 10.8L5.5 10.4L6.3 8.5L4.8 6.5L6.5 4.8L8.5 6.3ZM12 9.4a2.6 2.6 0 1 1 0 5.2a2.6 2.6 0 1 1 0-5.2Z",
  arrow: "M12 19V5.5M6.5 11 12 5.5l5.5 5.5",
  stop: "M8.5 7h7A1.5 1.5 0 0 1 17 8.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 15.5v-7A1.5 1.5 0 0 1 8.5 7Z",
  point: "M6 4l12.5 6.5-5.5 1.7-2 5.6Z",
  wake: "M12 9a3 3 0 1 1 0 6a3 3 0 1 1 0-6ZM7.2 16.8a6.8 6.8 0 0 1 0-9.6M16.8 7.2a6.8 6.8 0 0 1 0 9.6M4.4 19.6a10.7 10.7 0 0 1 0-15.2M19.6 4.4a10.7 10.7 0 0 1 0 15.2",
  sound:
    "M4 9.5h3.5L12 5.5v13l-4.5-4H4ZM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11",
  talk: "M6 4.5h12A2.5 2.5 0 0 1 20.5 7v7a2.5 2.5 0 0 1-2.5 2.5h-6.5L7 20.5v-4H6A2.5 2.5 0 0 1 3.5 14V7A2.5 2.5 0 0 1 6 4.5ZM8 10.5h8",
  key: "M8 8.5a4 4 0 1 1 0 8a4 4 0 1 1 0-8ZM12 12.5h8.5v3M17 12.5v2.5",
  server:
    "M5 4.5h14a1 1 0 0 1 1 1V10H4V5.5a1 1 0 0 1 1-1ZM4 13h16v5.5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1ZM7.5 7.3h.1M7.5 16.3h.1",
  shield:
    "M12 3.2 19 6v5.5c0 4.5-3 7.7-7 9.3c-4-1.6-7-4.8-7-9.3V6ZM9 12l2.2 2.2 4-4.2",
  screen:
    "M4.5 4.5h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1ZM9 20h6M12 16.5V20",
  book: "M6.5 4H18a1 1 0 0 1 1 1v15H6.5A1.5 1.5 0 0 1 5 18.5v-13A1.5 1.5 0 0 1 6.5 4ZM5.5 16.5H19M9 8h6",
};
for (const i of all("[data-icon]"))
  i.innerHTML =
    '<svg viewBox="0 0 24 24"><path d="' + icons[i.dataset.icon] + '"/></svg>';
for (let i = 0; i < 5; i++) $("wave").append(document.createElement("b"));
pilot.level((value) => {
  if (current.voice && !current.muted)
    $("wave").style.setProperty(
      "--signal",
      String(Math.min(1, 0.08 + value * 1.4)),
    );
});
let modeChosen = false;
let current = {},
  heard = "",
  toastTimer,
  lab = false,
  dictating = false;
const stopMicCheck = microphoneCheck(
  $("checkMic"),
  $("micLevel"),
  $("micResult"),
  () => current.micDevice,
  refreshMicrophones,
);
let inputList = 0;
async function refreshMicrophones() {
  const id = ++inputList;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    if (id !== inputList) return;
    const picker = $("micInput");
    const options = [new Option("System default", "")];
    for (const device of devices) {
      if (
        device.kind !== "audioinput" ||
        !device.deviceId ||
        device.deviceId === "default"
      )
        continue;
      options.push(
        new Option(
          device.label || "Microphone " + options.length,
          device.deviceId,
        ),
      );
    }
    const selected = current.micDevice || "";
    if (!options.some((option) => option.value === selected))
      options.push(new Option("Selected input unavailable", selected));
    picker.replaceChildren(...options);
    picker.value = selected;
  } catch {
    // A first mic test may be needed before the device list is available.
  }
}
$("micInput").onchange = async () => {
  const picker = $("micInput");
  picker.disabled = true;
  $("micResult").textContent = "";
  if (!(await action("micDevice", picker.value))) await action("state");
  refreshMicrophones();
};
navigator.mediaDevices?.addEventListener("devicechange", () => {
  if (!$("voice").hidden) refreshMicrophones();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopMicCheck();
});
window.addEventListener("pagehide", () => stopMicCheck());
let keyList = "";
// Pages to go back to, oldest first. Home is where every path starts.
let page = "home";
const visited = [];
function goBack() {
  if (page !== "home") tab(visited.pop() || "home", true);
}
function tab(id, back = false) {
  if (id !== page) {
    if (id === "home") visited.length = 0;
    else if (!back) visited.push(page);
    page = id;
  }
  $("back").hidden = id === "home";
  if (id !== "voice") stopMicCheck();
  else refreshMicrophones();
  for (const s of all("section")) s.hidden = s.id !== id;
  for (const b of all("nav button"))
    b.classList.toggle("selected", b.dataset.tab === id);
  // Drawn again each time, so a key that was shown is hidden.
  keyList = "";
  if (id === "models") loadKeys();
  if (id === "history") loadChats().catch(() => {});
}
// Saved chats, newest first. Their text is shown as it is, never as markup.
const chatTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
let chatList;
async function loadChats() {
  const chats = (await pilot.send("chats")) || [];
  // Drawing 2,000 rows takes a moment. Do it only when a chat was added.
  const list = chats.length + "/" + (chats.at(-1)?.at || "");
  if (list === chatList) return;
  chatList = list;
  $("chats").replaceChildren(
    ...chats.reverse().map(({ question, answer, at }) => {
      const row = document.createElement("div"),
        asked = document.createElement("b"),
        time = document.createElement("time");
      asked.textContent = question;
      time.textContent = chatTime.format(at);
      row.append(time, asked);
      if (answer) {
        const reply = document.createElement("p");
        reply.textContent = answer;
        row.append(reply);
      }
      return row;
    }),
  );
  $("chats").classList.toggle("none", !chats.length);
}
function toast(msg) {
  $("toast").hidden = false;
  $("toast").textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 4500);
}
function mode() {
  const live = $("mode").value === "live";
  $("modeInfo").textContent = live
    ? "Say “Hey Potato, open Chrome” for a shortcut. For AI, say “Hey Potato” and wait for Listening. Your provider can receive audio and primary screen images. Charges may apply."
    : "With a text AI connected, say “Hey Potato”, wait for “What should I do?” and ask for anything. Without one, only the listed commands run. Audio stays on this PC.";
}
function paintUpdate(d) {
  const { phase, version, percent } = d.update || {};
  const button = $("upgrade");
  const labels = {
    checking: "Checking…",
    available: "Install & restart",
    downloading: "Downloading " + percent + "%",
    installing: "Restarting…",
    waiting: "Restart to update",
    manual: "View release ↗",
    retry: "Retry install",
    offline: "Retry check",
  };
  const label = labels[phase] || "Check for updates";
  const downloading = phase === "downloading";
  const box = $("updates");
  box.dataset.phase = phase || "idle";
  button.setAttribute("aria-label", label);
  button.disabled = ["checking", "downloading", "installing"].includes(phase);
  button.classList.toggle("new", !!version && !button.disabled);
  const titles = {
    current: "Up to date",
    offline: "Could not connect",
    retry: "Update failed",
    waiting: "Ready to restart",
    available: "Update available",
    manual: "Manual update",
    checking: "Checking for updates…",
    installing: "Restarting Potato…",
    downloading: "Downloading update",
  };
  const hints = {
    available: "Click to install and restart Potato.",
    current: "Click to check again.",
    waiting: "End your session, then click to restart.",
    downloading:
      "Potato will restart after the download unless a session is active.",
    offline: "Check your connection and click to retry.",
    retry: "Click to retry the installation.",
    manual: "Click to open the release page.",
  };
  $("release").textContent = titles[phase] || label;
  $("updatePercent").textContent = downloading ? percent + "%" : "";
  $("updateBar").hidden = !downloading;
  $("updateBar").value = percent || 0;
  $("updateHint").textContent =
    "Potato " +
    (version || d.version) +
    (hints[phase] ? " · " + hints[phase] : "");
  $("daily").checked = d.daily && d.packaged;
  $("daily").parentElement.hidden = !d.packaged;
}
$("upgrade").onclick = () => {
  const version = current?.update?.version;
  return version ? action("install", version) : action("scan");
};
$("daily").onchange = () => action("daily", $("daily").checked);
function paint(d) {
  paintUpdate(d);
  if (d.studio) paintTasks(d.studio);
  const plan = d.planProgress;
  $("taskPlan").hidden = !plan;
  if (plan) {
    $("planIndex").textContent =
      (plan.stopped
        ? "Stopped · Confirmed "
        : plan.running
          ? "Step "
          : "Done · ") +
      (plan.stopped ? plan.completed : plan.index) +
      " / " +
      plan.total;
    $("planAction").textContent = plan.title;
    $("planBar").max = plan.total;
    $("planBar").value = plan.completed ?? plan.index - 1;
    $("taskPlan").dataset.phase = plan.stopped
      ? "stopped"
      : plan.running
        ? "working"
        : "complete";
  }
  $("routine").checked = d.review === "never";
  $("routine").disabled = !!d.active;
  $("mousePause").checked = !!d.mousePause;
  $("mousePause").disabled = !!d.active || d.review === "never";
  $("spaceCard").hidden = !d.spaceSupported;
  $("macBarHint").hidden = d.macBarShortcut === undefined;
  if (d.macBarShortcut !== undefined)
    $("macBarHint").textContent = d.macBarShortcut
      ? "Control + Space (⌃ Space) shows or hides the floating bar. Double Space works separately."
      : "Control + Space is busy. Check Keyboard Shortcuts → Input Sources in macOS, then restart Potato. " +
        (d.shortcut ? "Current shortcut · " + d.shortcut : "Use Island below.");
  $("desktopCard").hidden = d.provider === "minicpm";
  $("pointerCard").hidden = d.smartMouse === undefined;
  for (const id of [
    "spaceShortcuts",
    "shareDesktop",
    "smartMouse",
    "rememberChats",
  ]) {
    $(id).disabled = !!d.active;
    $(id).checked = !!d[id];
  }
  $("rememberChats").disabled = !!d.active || !d.canRemember;
  $("forgetMemory").disabled = !!d.active;
  $("memoryInfo").textContent =
    (d.canRemember ? "" : "Device encryption unavailable. Session only. ") +
    (d.memoryCount || 0) +
    " / 2,000 chats · Try “What did we discuss about Java?”";
  $("chooseFile").disabled = !!d.active;
  $("forgetFile").disabled = !!d.active;
  $("showFile").disabled = !!d.active;
  $("showFile").hidden = $("forgetFile").hidden = !d.taskFile;
  $("taskFile").textContent =
    d.taskFile ||
    "Saved screenshots and chosen files appear here until you clear them or quit.";
  $("routineInfo").textContent =
    d.review === "never"
      ? "Potato does what you say without asking, and the mouse doesn’t pause it. A wrong click could send, buy or delete something. Press Delete to stop."
      : "Potato asks before some actions. Press Delete to stop.";
  $("updates").hidden = !d.updatable;
  current = d;
  if (d.kind === "micInput") tab("voice");
  const names = {
    gemini: "Gemini Live",
    api: "OpenAI Realtime",
    openai: "OpenAI",
    chatgpt: "ChatGPT via Codex",
    google: "Google Gemini",
    routerlive: "Gemini via OpenRouter",
    custom: "Custom endpoint",
    local: "Local commands",
  };
  $("model").textContent = $("provider").textContent =
    names[d.provider] || d.provider;
  $("detail").textContent = d.configured
    ? (d.model || "Default model") +
      " · " +
      (d.direct
        ? "Direct voice available"
        : "Text and screenshots · Local dictation")
    : "No API key required for built-in commands.";
  for (const button of all('[data-op="bar"]')) {
    button.setAttribute("aria-pressed", String(!!d.barVisible));
    button.title =
      (d.barVisible
        ? "Hide island and stop listening for Hey Potato"
        : "Show island and listen for Hey Potato") +
      (d.shortcut ? " (" + d.shortcut + ")" : "");
  }
  $("review").textContent =
    "Approvals: " +
    ({
      all: "Clicks & keys",
      clicks: "Clicks",
      never: "Allow always",
      matters: "Sensitive actions",
    }[d.review] || "Settings");
  $("hands").hidden = d.review !== "never";
  // Hey Potato and local dictation use Windows speech; the Freefall test needs
  // the developer's Python environment.
  for (const el of all("[data-windows]")) el.hidden = d.windows === false;
  $("demo").hidden = !d.lab;
  if (typeof d.sound === "boolean") $("sound").checked = d.sound;
  // With a live voice model, Hey Potato should start the AI by default.
  if (
    !modeChosen &&
    d.direct &&
    $("mode").value !== "live" &&
    d.wake === "off"
  ) {
    $("mode").value = "live";
    mode();
  }
  if (d.kind === "lab") lab = true;
  if (d.kind === "dictating") dictating = true;
  if (["stop", "error", "done", "dictated"].includes(d.kind)) {
    lab = false;
    dictating = false;
  }
  const wake = d.wake !== "off",
    listening = d.voice || dictating || d.wake === "awake";
  const occupied = !!(d.active || wake || listening || d.startingMic);
  if (occupied) stopMicCheck();
  $("checkMic").disabled = occupied;
  $("micInput").disabled = occupied;
  $("checkMic").title = occupied
    ? "Stop listening and finish the current task first."
    : "";
  $("chatAudioOption").hidden = d.provider !== "chatgpt";
  $("chatAudio").disabled = occupied;
  $("chatAudio").checked = !!d.chatAudio;
  $("chatAudioHint").textContent =
    d.voiceEnabled === false
      ? "Enable Voice in Settings first."
      : d.chatAudio
        ? "Voice requests send audio and screen images to ChatGPT. Potato selects an audio-capable model for the mic."
        : "Direct audio is off. Turning it on sends microphone audio to ChatGPT during voice requests." +
          (d.packagedSpeech
            ? ""
            : " This build has no bundled Whisper. You can still type.");
  $("privacy").textContent = d.startingMic
    ? "Mic starting"
    : d.muted
      ? "Mic muted · Tap Space to unmute"
      : listening
        ? "Mic on · Listening"
        : wake
          ? "Mic on · Hey Potato"
          : "Mic off";
  $("privacy").classList.toggle("on", wake || listening);
  $("state").textContent = d.startingMic
    ? "Starting voice…"
    : d.muted
      ? "Muted"
      : lab
        ? "Testing Freefall"
        : listening
          ? "I’m listening…"
          : d.active
            ? "Working…"
            : wake
              ? "Say “Hey Potato”"
              : "What shall we do today?";
  // Parking the bar to capture a frame triggers a visibility sync. Keep the
  // live transcript through that repaint, and clear it with the turn.
  if (
    !d.voice ||
    d.muted ||
    [
      "reply",
      "done",
      "missed",
      "paused",
      "stop",
      "error",
      "ended",
      "notice",
    ].includes(d.kind)
  )
    heard = "";
  else if (d.kind === "heard") heard = d.text;
  $("hint").textContent = d.startingMic
    ? "Wait for the microphone to turn on."
    : d.muted
      ? "Nothing you say reaches the AI. Tap Space once to unmute."
      : lab
        ? "Scripted offline session"
        : d.voice
          ? "Voice and screen sharing active"
          : dictating
            ? "Speak one English command."
            : d.wake === "awake"
              ? "Try “open calculator” or “scroll down”."
              : wake
                ? d.wake === "armed"
                  ? "Wake to start AI voice and screen sharing."
                  : "Follow up within 30 seconds without repeating Hey Potato."
                : "Speak naturally or type a task.";
  $("wave").classList.toggle("active", !!(listening || d.active || lab));
  $("wave").classList.toggle("liveInput", !!d.voice);
  if (!d.voice || d.muted) $("wave").style.removeProperty("--signal");
  const micModel =
    d.provider === "chatgpt" &&
    d.direct &&
    (d.chatAudioModels?.includes(d.model) ? d.model : d.chatAudioModels?.[0]);
  $("mic").title = micModel
    ? "Start voice and share screen with " + micModel
    : d.direct
      ? "Start AI voice and share screen"
      : "Dictate one English command";
  if (micModel && micModel !== d.model)
    $("detail").textContent = "Text: " + d.model + " · Voice: " + micModel;
  for (const b of all("[data-start]"))
    b.textContent = wake ? "Turn off Hey Potato" : "Enable “Hey Potato”";
  $("mode").disabled = wake;
  $("liveReplies").checked = d.liveReplies !== false;
  if (typeof teachPaint === "function") teachPaint(d);
  if (heard) $("hint").textContent = "Heard · " + heard;
  if (d.kind === "heard") return;
  if (d.kind === "dictating" && d.text.startsWith("Say your"))
    $("hint").textContent = d.text;
  if (d.text) {
    const message =
      d.kind === "done" && d.text === "Done" ? "Task completed ✓" : d.text;
    const row = document.createElement("div"),
      time = document.createElement("time");
    row.textContent = message;
    row.className = d.kind;
    time.textContent = new Date().toLocaleTimeString("en-GB");
    row.append(time);
    $("feed").prepend(row);
    if ($("feed").children.length > 60) $("feed").lastChild.remove();
    $("latest").textContent = message + "  ›";
    if (d.kind === "error" || d.text.startsWith("Try open")) toast(d.text);
    if (!$("history").hidden) loadChats().catch(() => {});
  }
}
async function action(op, data) {
  if (op !== "state") stopMicCheck();
  try {
    const d = await pilot.send(op, data);
    if (typeof d === "string") {
      toast(d);
      return false;
    }
    if (d) paint(d);
    return true;
  } catch {
    toast("Could not complete that action. Check Settings.");
    return false;
  }
}
pilot.watch((d) => {
  paint(d);
  if (!$("models").hidden && ["sync", "ready"].includes(d.kind)) loadKeys();
});
$("chatAudio").onchange = async () => {
  if (!(await action("chatAudio", $("chatAudio").checked)))
    await action("state");
};
for (const id of ["routine", "mousePause"])
  $(id).onchange = async () => {
    await action(id, $(id).checked);
    await action("state");
  };
for (const id of ["chooseFile", "showFile", "forgetFile"])
  $(id).onclick = () => action(id);
pilot.transcript((s) => {
  tab("home");
  $("prompt").value = s;
  $("prompt").focus();
});
$("back").onclick = goBack;
for (const b of all("[data-tab]")) b.onclick = () => tab(b.dataset.tab);
for (const b of all("[data-op]")) b.onclick = () => action(b.dataset.op);
for (const b of all("[data-account]"))
  b.onclick = () => action("account", b.dataset.account);
// The dial starts listening, and stops it while Potato listens.
$("mic").onclick = () =>
  action(current.voice || current.startingMic || dictating ? "stop" : "voice");
// Your keys. The page only holds a whole key while it is being shown.
const el = (tag, text, props) =>
  Object.assign(document.createElement(tag), { textContent: text }, props);
async function loadKeys(list) {
  const { keys } = list || (await pilot.send("keys"));
  if (!list && JSON.stringify(keys) === keyList) return;
  keyList = JSON.stringify(keys);
  $("noKeys").hidden = keys.length > 0;
  $("keys").replaceChildren(
    ...keys.map((k) => {
      const row = el("li", ""),
        masked = "•••• •••• " + (k.ending || "••••"),
        code = el("code", masked),
        when = k.added
          ? "Connected " +
            new Date(k.added).toLocaleString([], {
              dateStyle: "medium",
              timeStyle: "short",
            })
          : k.from
            ? "From the " + k.from + " setting in Windows"
            : "Connected before Potato kept dates";
      const title = el("b", k.name);
      if (k.used) title.append(el("em", "In use"));
      const about = el("small", [when, k.address].filter(Boolean).join(" · "));
      let timer;
      const hide = () => {
        clearTimeout(timer);
        code.textContent = masked;
        show.textContent = "Show";
      };
      const show = el("button", "Show", {
        ariaLabel: "Show or hide the " + k.name + " key",
        onclick: async () => {
          if (show.textContent === "Hide") return hide();
          const { key } = (await pilot.send("showKey", k.slot)) || {};
          if (!key) return toast("This key can’t be read. Add it again.");
          code.textContent = key;
          show.textContent = "Hide";
          timer = setTimeout(hide, 30000);
        },
      });
      const remove = el("button", "Remove", {
        ariaLabel: "Remove the " + k.name + " key",
        hidden: !!k.from,
        onblur: () => (remove.textContent = "Remove"),
        onclick: async () => {
          if (remove.textContent === "Remove") {
            remove.textContent = "Press again to remove";
            return;
          }
          const left = await pilot.send("removeKey", k.slot);
          if (left) loadKeys(left);
        },
      });
      row.append(title, about, code, show, remove);
      return row;
    }),
  );
}
const dialog = document.querySelector("dialog");
const others = () =>
  current.owner?.on ? "" : "Nearby voices can trigger actions. ";
for (const b of all("[data-start]"))
  b.onclick = () => {
    if (current.wake !== "off") return action("wake", "off");
    if ($("mode").value === "live" && !current.direct) {
      toast("Select a direct voice model first.");
      tab("models");
      return;
    }
    $("consent").textContent =
      $("mode").value === "live"
        ? "Windows listens locally until you turn Hey Potato off, including after a restart. Hey Potato followed by a listed shortcut runs it automatically. " +
          others() +
          "Hey Potato alone starts sharing microphone audio and the primary display with your AI provider. Usage may cost money."
        : "Your mic stays on locally until you turn Hey Potato off, including after a restart. After “Hey Potato”, listed commands run automatically. If a text AI is connected, your next sentence is sent to it with a screenshot. " +
          others() +
          "Say “go to sleep” for standby.";
    dialog.showModal();
  };
$("cancel").onclick = () => dialog.close();
$("allow").onclick = () => {
  dialog.close();
  tab("home");
  action("wake", $("mode").value);
};
$("mode").onchange = () => {
  modeChosen = true;
  mode();
};
$("sound").onchange = () => action("sound", $("sound").checked);
mode();
$("speak").onchange = () => action("speak", $("speak").checked);
$("forgetMemory").onclick = async () => {
  if (await action("forgetMemory"))
    toast("Conversation memory, routines and preferences cleared.");
};
for (const id of [
  "spaceShortcuts",
  "shareDesktop",
  "smartMouse",
  "rememberChats",
])
  $(id).onchange = async () => {
    if (!(await action(id, $(id).checked))) $(id).checked = !!current[id];
  };
$("liveReplies").onchange = () =>
  action("liveReplies", $("liveReplies").checked);
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText("http://localhost:11434/v1");
    toast("Copied http://localhost:11434/v1");
  } catch {
    toast("http://localhost:11434/v1");
  }
};
$("clear").onclick = async () => {
  await pilot.send("clearChats");
  await loadChats();
  $("feed").replaceChildren();
  $("latest").textContent = "View activity";
};
document.querySelector("form").onsubmit = async (e) => {
  e.preventDefault();
  const v = $("prompt").value;
  if (v.trim() && (await action("send", v)) && $("prompt").value === v)
    $("prompt").value = "";
};
document.onkeydown = (e) => {
  if (
    e.altKey &&
    e.key === "ArrowLeft" &&
    !document.querySelector("dialog[open]")
  ) {
    e.preventDefault();
    return goBack();
  }
  // In a text box Delete edits the text.
  const editing = e.target.matches?.("input, textarea, select");
  if (e.key === "Delete" && !document.querySelector("dialog[open]") && !editing)
    action("stop");
};
const studioAction = (op, data = {}) => action("studio", { op, ...data });
function jobHint() {
  const reminder = $("jobKind").value === "remind";
  $("jobTopic").placeholder = reminder
    ? "What should I remind you about?"
    : "What should I look up?";
  $("taskHelp").textContent = reminder
    ? "Choose a local time. Keep Potato open for notifications."
    : "Only the topic goes to Wikipedia and Wikidata. Leave the time blank to start now. Keep Potato open for scheduled tasks.";
  $("jobAdd").textContent = reminder
    ? "Set reminder"
    : $("jobAt").value
      ? "Schedule"
      : "Research now";
}
$("jobKind").onchange = $("jobAt").oninput = jobHint;
jobHint();
$("jobAdd").onclick = async () => {
  const when = $("jobAt").value;
  const at = when ? new Date(when).getTime() : undefined;
  if (when && !Number.isFinite(at)) return toast("Choose a valid time.");
  if (
    await studioAction($("jobKind").value, { text: $("jobTopic").value, at })
  ) {
    $("jobAt").value = $("jobTopic").value = "";
    jobHint();
  }
};
for (const [button, op, name, text] of [
  ["savePhrase", "save", "phrase", "steps"],
  ["saveFact", "remember", "factKey", "factText"],
]) {
  $(button).onclick = async () => {
    if (await studioAction(op, { name: $(name).value, text: $(text).value }))
      $(name).value = $(text).value = "";
  };
}
function node(parent, tag, text, style) {
  const el = document.createElement(tag);
  if (style) el.className = style;
  if (text) el.textContent = text;
  parent.append(el);
  return el;
}
function control(parent, title, fn) {
  const btn = node(parent, "button", title);
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      await fn();
    } finally {
      btn.disabled = false;
    }
  };
}
function renderJob(el, j) {
  const { id, status } = j;
  const expanded = el.querySelector("details")?.open;
  el.replaceChildren();
  const line = node(el, "div", "", "workRow");
  node(line, "b", j.text);
  node(
    line,
    "span",
    status === "working" ? "Checking sources · " + j.checked + "/2" : status,
    "jobState",
  );
  node(
    el,
    "small",
    (j.type === "remind" ? "Reminder" : "Research") +
      " · " +
      new Date(j.at).toLocaleString(),
  );
  if (j.items.length) {
    const details = node(el, "details");
    details.open = !!expanded;
    node(details, "summary", j.items.length + " source excerpts");
    for (const item of j.items) {
      node(details, "b", item.title + " · " + item.source);
      node(details, "p", item.body);
      node(details, "small", item.url);
    }
  }
  const buttons = node(el, "div", "", "workRow");
  if (["ready", "partial"].includes(status)) {
    control(buttons, "Save report", () => studioAction("report", { id }));
    control(buttons, "Save slides", () => studioAction("slides", { id }));
  }
  if (
    j.type === "research" &&
    ["partial", "unavailable", "interrupted", "missed"].includes(status)
  )
    control(buttons, "Try again", () => studioAction("retry", { id }));
  control(
    buttons,
    ["working", "scheduled"].includes(status) ? "Cancel" : "Remove",
    () => studioAction("remove", { id }),
  );
  if (j.document) {
    node(el, "p", "Saved in Documents · " + j.document.name);
    const row = node(el, "div", "", "workRow");
    const to = node(row, "input");
    to.type = "email";
    to.placeholder = "Recipient for attached file";
    to.setAttribute("aria-label", "Email recipient");
    control(row, "Save email draft", () =>
      studioAction("draft", { id, to: to.value.trim() }),
    );
    node(
      el,
      "small",
      j.email
        ? "Unsent in Documents · " + j.email
        : "Saves an unsent .eml file in Documents. Review it in your mail app.",
    );
  }
}
let savedKey;
function paintTasks(data) {
  const { jobs, routines, facts, suggestions } = data;
  $("taskStorage").textContent = data.storageError
    ? "Device storage unavailable. New changes only last for this session."
    : data.persist
      ? "Saved on this device with encryption. Exported files in Documents are separate."
      : "Session only. Device encryption unavailable.";
  const count = jobs.filter((j) =>
    ["working", "due", "missed", "interrupted"].includes(j.status),
  ).length;
  $("taskCount").hidden = !count;
  $("taskCount").textContent = count;
  // Repaint individual jobs. Other tasks may finish while a recipient is being typed.
  const list = $("jobList");
  for (const el of Array.from(list.children))
    if (!jobs.some((j) => j.id === el.dataset.job)) el.remove();
  jobs.forEach((job, i) => {
    let el = list.children[i];
    if (el?.dataset.job !== job.id) {
      el = document.createElement("div");
      el.dataset.job = job.id;
      list.insertBefore(el, list.children[i] || null);
    }
    const key = [job.status, job.checked, job.document?.name, job.email].join(
      "/",
    );
    if (el.dataset.key !== key) {
      renderJob(el, job);
      el.dataset.key = key;
    }
  });
  const key = JSON.stringify([routines, facts, suggestions]);
  if (key === savedKey) return;
  savedKey = key;
  $("suggested").replaceChildren();
  for (const text of suggestions)
    control($("suggested"), "Use repeated command · " + text, () => {
      $("steps").value = text;
      $("phrase").focus();
    });
  for (const [container, items, routine] of [
    ["savedPhrases", routines, true],
    ["savedFacts", facts, false],
  ]) {
    const area = $(container);
    area.replaceChildren();
    for (const { name, text } of items) {
      const row = node(area, "div", "", "workRow savedRow");
      const title = node(row, "div");
      node(title, "b", name);
      node(title, "p", text);
      if (routine)
        control(row, "Run", () => action("send", "run routine " + name));
      control(row, "Edit", () => {
        $(routine ? "phrase" : "factKey").value = name;
        $(routine ? "steps" : "factText").value = text;
        $(routine ? "steps" : "factText").focus();
      });
      control(row, "Remove", () =>
        studioAction(routine ? "deleteRoutine" : "deleteFact", { name }),
      );
    }
  }
}
// voice-setup.js loads next and paints its own part of this.
setTimeout(() => action("state"));
