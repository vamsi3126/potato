const { BrowserWindow, ipcMain, app, shell } = require("electron");
const path = require("node:path"),
  fs = require("node:fs"),
  { promisify } = require("node:util"),
  { spawn, execFile } = require("node:child_process");

const {
  translateCommand,
  search,
  splitCommand,
  followUp,
  dictationFor,
} = require("./potato-commands");
const theme = require("./theme");
const { toPcm } = require("./voice-id");
const otherVoice = "Ignored a voice that didn’t sound like you";
function chrome() {
  for (const key of ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]) {
    const root = process.env[key];
    if (!root) continue;
    const exe = path.join(
      root,
      "Google",
      "Chrome",
      "Application",
      "chrome.exe",
    );
    if (fs.existsSync(exe)) return exe;
  }
  throw Error("Chrome installation not found.");
}
// Open a page in Chrome and say where it opened. chrome() only knows the
// Windows install folders. macOS finds Chrome by name, and without Chrome the
// page opens in the default browser, as it does on Linux.
async function openPage(url, platform = process.platform) {
  if (platform === "win32") {
    // An empty tab in front is used up before another one is opened.
    if (await openPage.reuse?.(url).catch(() => false)) return "Chrome";
    await new Promise((resolve, reject) => {
      const child = spawn(chrome(), ["--new-tab", url], {
        stdio: "ignore",
        detached: true,
      });
      child.once("error", reject);
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
    return "Chrome";
  }
  if (platform === "darwin")
    try {
      await promisify(execFile)("/usr/bin/open", ["-a", "Google Chrome", url]);
      return "Chrome";
    } catch {
      // Chrome isn't installed. The default browser will do.
    }
  await shell.openExternal(url);
  return "your browser";
}
// Accounts the person signs in to in the browser. Potato works in them on
// screen and holds no password or token for any of them.
const accounts = {
  gmail: "https://mail.google.com/",
  calendar: "https://calendar.google.com/",
  drive: "https://drive.google.com/",
  outlook: "https://outlook.live.com/mail/",
  github: "https://github.com/login",
  whatsapp: "https://web.whatsapp.com/",
  linkedin: "https://www.linkedin.com/",
};
// PowerShell can't read scripts inside the app archive. They ship unpacked.
const script = (name) =>
  path
    .join(__dirname, name)
    .replace("app.asar" + path.sep, "app.asar.unpacked" + path.sep);
const windows = process.platform === "win32";
// The offline Freefall test needs the developer's Python environment.
const labPython = path.resolve(
  __dirname,
  "../../.potato-env/Scripts/python.exe",
);
function start(adapter) {
  // A soft chime tells the person Potato heard them, like a smart speaker.
  const soundPath = path.join(app.getPath("userData"), "potato-sound.txt");
  let sound = true;
  try {
    sound = fs.readFileSync(soundPath, "utf8") !== "off";
  } catch {}
  // Hey Potato stays on across restarts until the person turns it off.
  const wakePath = path.join(app.getPath("userData"), "potato-wake.txt");
  const saveWake = (value) => {
    try {
      fs.writeFileSync(wakePath, value);
    } catch {}
  };
  let listener,
    lastEvent = 0,
    misfires = 0,
    wakeState = "off",
    // "live" or "local" while the person wants Hey Potato. An AI voice session
    // pauses the listener; it comes back when that session ends.
    wakeMode = null,
    // While the island is on, Potato listens for its name. Turning Hey Potato
    // off keeps it quiet until the island is switched on again.
    resting = false,
    away = 0,
    cloudWake = false,
    told,
    // A spoken request gets a spoken answer.
    aloud = false,
    idle,
    pending = false,
    // Reading the lines that teach Potato the owner's voice, then the trial
    // “Hey Potato” at the end: "starting", "ready", "again" or "done".
    teaching = false,
    trial = null;
  const { owner } = adapter;
  const state = () => ({
    ...adapter.state(),
    ...theme.state(),
    wake: wakeState,
    sound,
    // Hey Potato, dictation and spoken replies use Windows speech.
    windows,
    lab: windows && fs.existsSync(labPython),
    owner: owner ? { ...owner.state(), trial } : null,
  });
  const wantedWake = (now) =>
    teaching
      ? null
      : wakeMode
        ? wakeMode === "live" && now.direct
          ? "live"
          : "local"
        : windows &&
            now.barVisible &&
            now.voiceEnabled &&
            !now.settingUp &&
            !resting
          ? now.direct
            ? "live"
            : "local"
          : null;
  function tellBar() {
    if (told === wakeState) return;
    told = wakeState;
    adapter.wake?.(wakeState);
  }
  let chimed = 0;
  function chime(kind = "on") {
    if (!sound || pulse.isDestroyed()) return;
    const now = Date.now();
    // Hey Potato followed by the voice session starting is one moment, one sound.
    if (kind === "on" && now - chimed < 1500) return;
    chimed = now;
    pulse.webContents.send("potato:chime", kind);
  }
  function disableWake() {
    clearTimeout(idle);
    wakeState = "off";
    if (listener) {
      listener.kill();
      listener = null;
    }
  }
  // The last step of learning a voice uses the real listener.
  async function tryVoice(line, clip, child) {
    if (line === "READY") {
      trial = "ready";
      return notify("sync");
    }
    if (trial === "done" || !/^(?:HEARD|UNSURE) \w+ potato\b/.test(line))
      return;
    const ok = await owner.confirm(clip).catch(() => false);
    if (listener !== child || !trial) return;
    trial = ok ? "done" : "again";
    if (ok) disableWake();
    notify("sync");
  }
  function endTeaching() {
    owner?.cancel();
    if (trial) disableWake();
    teaching = false;
    trial = null;
  }
  async function teach({ do: step, audio } = {}) {
    if (!owner?.supported) return "Voice matching isn’t available here.";
    if (step === "end") {
      endTeaching();
      return state();
    }
    // Losing the window must never leave the microphone path half set up.
    if (!w.isFocused()) return "Bring Potato to the front first.";
    if (step === "begin") {
      if (adapter.state().active || occupied())
        return "Stop the current task first.";
      endTeaching();
      disableWake();
      teaching = true;
      owner.begin();
    } else if (step === "line" && teaching) {
      const bytes = audio instanceof Uint8Array ? audio : null;
      if (!bytes || bytes.length > 16000 * 2 * 15) return "Start again.";
      const problem = await owner.learn(toPcm(Buffer.from(bytes)), 16000);
      if (problem) return { problem };
    } else if (step === "try" && teaching && owner.enrolled) {
      trial = "starting";
      disableWake();
      enableWake(false);
    } else if (step === "skip") {
      endTeaching();
      owner.skip();
    } else if (step === "on" || step === "off") {
      if (adapter.state().active || occupied())
        return "Stop the current task first.";
      owner.set(step === "on");
      // The listener starts again with or without the sound of each phrase.
      disableWake();
    } else if (step === "forget") {
      if (adapter.state().active || occupied())
        return "Stop the current task first.";
      owner.forget();
      disableWake();
    }
    notify("sync");
    return state();
  }
  function enableWake(cloud) {
    cloudWake = cloud;
    // The island shows this itself, so no card pops up each time.
    const tell = (text) => (wakeMode ? notify("wake", text) : notify("sync"));
    const { Listener } = require("./wake");
    const session = new Listener();
    const { SystemRoot, APPDATA, LOCALAPPDATA, USERPROFILE, TEMP, PATH } =
      process.env;
    const child = (listener = spawn(
      path.join(SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        script("wake.ps1"),
        ...(trial || owner?.on ? ["-Audio"] : []),
      ],
      {
        env: { SystemRoot, APPDATA, LOCALAPPDATA, USERPROFILE, TEMP, PATH },
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      },
    ));
    wakeState = "starting";
    if (!trial) tell("Starting local speech recognition");
    const failed = () => {
      if (listener === child) {
        disableWake();
        if (trial) trial = "failed";
        // Try again after a passing fault, but never loop on a broken setup.
        if (++misfires >= 3) {
          wakeMode = null;
          resting = true;
        }
        notify(
          "error",
          "Hey Potato couldn’t listen. Check microphone permission and Windows English (US) speech.",
        );
      }
    };
    child.on("error", failed);
    child.on("exit", failed);
    require("node:readline")
      .createInterface({ input: child.stdout })
      .on("line", async (raw) => {
        if (listener !== child) return;
        const [line, clip] = raw.split("\t");
        if (trial) return tryVoice(line, clip, child);
        if (line !== "READY" && owner?.on) {
          // A little easier for Stop, so a hurried one still works.
          const slack = /\bstop$/.test(line) ? 0.1 : 0;
          const mine = await owner.hears(clip, slack);
          if (listener !== child) return;
          if (!mine) {
            // Only listed under Activity. Potato doesn't answer strangers.
            if (/ potato\b/.test(line)) notify("ignored", otherVoice);
            return;
          }
        }
        const standby = () => {
          wakeState = cloud ? "armed" : "standby";
          tell(
            cloud
              ? "Say Hey Potato to start AI voice"
              : "Say Hey Potato to wake",
          );
        };
        if (line === "READY") {
          misfires = 0;
          standby();
          return;
        }
        // Heard without enough confidence: never run it. Stop still stops.
        if (line.startsWith("UNSURE ")) {
          const doubt = session.doubt(line.slice(7));
          if (doubt === "stop") {
            chime("off");
            halt();
          } else if (doubt)
            notify("wake", "Did you say “" + doubt + "”? Say it again.");
          return;
        }
        if (!line.startsWith("HEARD ")) return;
        const cmd = session.hear(line.slice(6), Date.now(), cloud);
        if (!cmd) return;
        if (cmd === "stop") {
          chime("off");
          halt();
          return;
        }
        const startLive = cloud && cmd === "wake";
        clearTimeout(idle);
        if (cmd === "sleep") {
          chime("off");
          generation++;
          standby();
          return;
        }
        chime("on");
        wakeState = cloud ? "armed" : "awake";
        idle = setTimeout(standby, 30000);
        if (cmd === "help") {
          notify(
            "wake",
            "Try open Chrome, open WhatsApp, take a screenshot, new tab, scroll down or show desktop.",
          );
          return;
        }
        const ask = cmd === "wake" && !cloud && adapter.state().configured;
        if (cmd === "wake" && !cloud && !ask) {
          notify("wake", "Listening for commands for 30 seconds");
          return;
        }
        if (pending || openingPage || adapter.state().active) {
          notify("wake", "Busy. Repeat when ready.");
          return;
        }
        const token = ++generation;
        pending = true;
        if (startLive) {
          disableWake();
          notify(
            "wake",
            "Starting AI voice. Wait for Listening before speaking.",
          );
        } else notify("wake", ask ? "Yes?" : "Heard · " + cmd);
        try {
          // A text-only AI is connected: take one spoken request of any kind.
          if (ask) {
            disableWake();
            await new Promise((r) => setTimeout(r, 300));
            if (token === generation && !w.isDestroyed()) dictate("", true);
            return;
          }
          if (cmd === "youtube search") {
            disableWake();
            show();
            await new Promise((r) => setTimeout(r, 300));
            if (token === generation && !w.isDestroyed())
              dictate("YouTube par ");
            return;
          }
          if (cmd === "open youtube") {
            await web(cmd);
            return;
          }
          if (w.isFocused()) w.minimize();
          await new Promise((r) => setTimeout(r, 400));
          if (
            token !== generation ||
            w.isDestroyed() ||
            adapter.state().active ||
            (!startLive && listener !== child) ||
            (startLive && !adapter.state().direct)
          )
            return;
          await adapter.dispatch(
            startLive ? "voice" : "send",
            startLive ? "" : cmd,
          );
        } catch {
          notify("error", "Command interrupted");
        } finally {
          pending = false;
        }
      });
  }
  // Fit the dashboard on small or scaled screens, centered in the work area.
  const area = require("electron").screen.getPrimaryDisplay().workArea;
  const width = Math.min(1060, area.width - 48),
    height = Math.min(738, area.height - 48);
  const w = new BrowserWindow({
    width,
    height,
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    minWidth: Math.min(920, width),
    minHeight: Math.min(600, height),
    show: false,
    skipTaskbar: !!adapter.trayOnly,
    backgroundColor: theme.background(),
    autoHideMenuBar: true,
    title: "Potato",
    icon: path.join(__dirname, "../assets/potato.png"),
    webPreferences: {
      preload: path.join(__dirname, "potato-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  w.removeMenu();
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  let generation = 0,
    lab,
    openingPage = false,
    dictation,
    fade,
    speaker,
    speak = false;
  function speakReply(text) {
    if (
      (!speak && !aloud) ||
      listener ||
      dictation ||
      adapter.state().voice ||
      !text
    )
      return;
    aloud = false;
    if (speaker) speaker.kill();
    const { SystemRoot, APPDATA, LOCALAPPDATA, USERPROFILE, TEMP, PATH } =
      process.env;
    const p = (speaker = spawn(
      path.join(SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        script("speak.ps1"),
        ...Object.entries(adapter.speech?.() || {}).flatMap(([key, value]) => [
          "-" + key,
          value,
        ]),
      ],
      {
        env: { SystemRoot, APPDATA, LOCALAPPDATA, USERPROFILE, TEMP, PATH },
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
      },
    ));
    // The last line of a chunk is the sound being spoken now.
    p.stdout.on("data", (data) => {
      const id = data.toString().trim().split(/\s+/).at(-1);
      if (speaker === p && /^\d+$/.test(id)) adapter.mouth?.(+id);
    });
    p.on("error", () => notify("error", "Speech unavailable"));
    p.on("exit", (code) => {
      if (!speaker || speaker === p) adapter.mouth?.(null);
      if (speaker === p) {
        speaker = null;
        if (code) notify("error", "Windows speech could not play");
      }
    });
    p.stdin.on("error", () => {});
    p.stdin.end(String(text).slice(0, 450));
    adapter.stopKey?.();
  }
  const pulse = new BrowserWindow({
    width: 340,
    height: 84,
    show: false,
    frame: false,
    transparent: true,
    focusable: false,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, "pulse-preload.js"),
      // The chime plays without a click, even while the card is hidden.
      autoplayPolicy: "no-user-gesture-required",
      backgroundThrottling: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  pulse.setIgnoreMouseEvents(true);
  pulse.setContentProtection(true);
  pulse.loadFile(path.join(__dirname, "pulse.html"));
  w.on("restore", () => pulse.isDestroyed() || pulse.hide());
  const notify = (kind, text = "") => {
    lastEvent = Date.now();
    if (kind === "voice" || kind === "stop") disableWake();
    tellBar();
    if (kind === "voice") chime("on");
    if (kind === "mute" || kind === "unmute") chime(kind);
    if (kind === "ended") {
      chime("off");
    }
    if (!w.isDestroyed())
      w.webContents.send("potato:event", { kind, text, ...state() });
    if (pulse.isDestroyed() || w.isDestroyed()) return;
    if (kind === "stop") {
      pulse.hide();
      return;
    }
    // On a Mac with a notch the island already shows this.
    if (
      !w.isFocused() &&
      !adapter.island?.() &&
      [
        "voice",
        "heard",
        "missed",
        "wake",
        "step",
        "busy",
        "done",
        "review",
        "notice",
        "note",
        "reply",
        "paused",
      ].includes(kind)
    ) {
      const a = require("electron").screen.getPrimaryDisplay().workArea;
      const [width, height] = pulse.getSize();
      pulse.setPosition(a.x + a.width - width - 8, a.y + a.height - height - 8);
      pulse.webContents.send("potato:pulse", { kind, text });
      pulse.showInactive();
      clearTimeout(fade);
      // A question or a pause stays until the next event; news fades.
      const keep = ["review", "paused", "notice"].includes(kind);
      fade = setTimeout(
        () => {
          if (pulse.isDestroyed()) return;
          pulse.webContents.send("potato:pulse", null);
          fade = setTimeout(() => pulse.isDestroyed() || pulse.hide(), 260);
        },
        keep ? 9000 : kind === "voice" || kind === "wake" ? 4200 : 3200,
      );
    }
  };
  // Whatever paused the listener (a task, dictation, Stop, an AI session),
  // listen for Hey Potato again once everything is quiet.
  const watch = setInterval(() => {
    if (w.isDestroyed()) return;
    adapter.stopKey?.();
    if (trial) return;
    const now = adapter.state();
    // The island steps aside for a moment while Potato takes a picture.
    away = now.barVisible ? 0 : away + 1;
    if (away > 2) resting = false;
    const want = away && away <= 2 && listener ? undefined : wantedWake(now);
    if (listener && want !== undefined && !pending) {
      if (!want || cloudWake !== (want === "live")) {
        disableWake();
        notify("sync");
      }
    }
    tellBar();
    if (!want || listener) return;
    if (openingPage || lab || dictation || pending || speaker) return;
    if (Date.now() - lastEvent < 1500) return;
    if (now.active || now.voice || now.startingMic) return;
    enableWake(want === "live");
  }, 500);
  watch.unref();
  // Stop ends the task. It does not turn Hey Potato off.
  function halt() {
    expires = 0;
    aloud = false;
    disableWake();
    generation++;
    if (speaker) {
      speaker.kill();
      speaker = null;
    }
    if (dictation) {
      dictation.kill();
      dictation = null;
    }
    if (lab) {
      lab.kill();
      lab = null;
    }
    adapter.stop();
    notify("stop", "Session stopped");
  }
  function dictate(prefix = "", run = false) {
    // Windows speech runs through PowerShell, which a Mac doesn't have.
    if (!windows) {
      notify(
        "error",
        "Windows dictation isn’t available here. Use the mic in the bar, or type your request.",
      );
      return;
    }
    const { SystemRoot, APPDATA, LOCALAPPDATA, USERPROFILE, TEMP, PATH } =
      process.env;
    const p = (dictation = spawn(
      path.join(SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        script("dictate.ps1"),
        ...(owner?.on ? ["-Audio"] : []),
      ],
      {
        env: { SystemRoot, APPDATA, LOCALAPPDATA, USERPROFILE, TEMP, PATH },
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      },
    ));
    adapter.dictating?.();
    adapter.stopKey?.();
    notify("dictating", "Starting Windows speech • English US");
    const resumeToken = generation;
    async function end(text) {
      if (dictation !== p) return;
      dictation = null;
      p.kill();
      if (run) {
        const request = text?.trim().slice(0, 5000);
        if (!request) {
          notify("missed", "I didn’t catch that. Say Hey Potato again.");
          return;
        }
        if (resumeToken !== generation || adapter.state().active) return;
        notify("heard", request);
        if (await web(request)) return;
        if (w.isFocused()) w.minimize();
        await new Promise((r) => setTimeout(r, 360));
        if (resumeToken === generation && !w.isDestroyed()) {
          aloud = true;
          await adapter.dispatch("send", request);
        }
        return;
      }
      if (prefix) {
        if (text?.trim()) await web(prefix + text.trim().slice(0, 300));
        else notify("error", "I missed the search. Say YouTube search again.");
        return;
      }
      if (text) w.webContents.send("potato:transcript", text.slice(0, 5000));
      notify(
        text ? "dictated" : "error",
        text
          ? "Voice draft ready • review and send"
          : "No speech detected. Check your Windows microphone.",
      );
    }
    require("node:readline")
      .createInterface({ input: p.stdout })
      .on("line", (s) => {
        if (dictation !== p) return;
        if (s === "READY" && prefix)
          notify("dictating", "What should I search for on YouTube?");
        else if (s === "READY" && run) notify("wake", "What should I do?");
        else if (s === "READY")
          notify("dictating", "Listening locally • one English command");
        if (!s.startsWith("TEXT ")) return;
        const [text, clip] = s.slice(5).split("\t");
        if (!owner?.on) return end(text);
        owner.hears(clip).then((mine) => {
          if (dictation !== p) return;
          if (mine) end(text);
          else notify("ignored", otherVoice);
        });
      });
    p.on("exit", () => end());
    p.on("error", () => end());
    setTimeout(() => end(), 20000).unref();
  }
  // Take one spoken request, as after "Hey Potato".
  async function listen() {
    if (pending || openingPage || lab || dictation || adapter.state().active)
      return;
    const token = ++generation;
    if (speaker) speaker.kill();
    speaker = null;
    disableWake();
    pending = true;
    adapter.stopKey?.();
    // Windows needs a moment to let go of the microphone.
    await new Promise((resolve) => setTimeout(resolve, 300));
    pending = false;
    if (token === generation && !w.isDestroyed()) dictate("", true);
  }
  function show() {
    if (!w.isDestroyed()) {
      w.restore();
      w.show();
      w.focus();
    }
  }
  function demo() {
    const env = {
      SystemRoot: process.env.SystemRoot,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      APPDATA: process.env.APPDATA,
      USERPROFILE: process.env.USERPROFILE,
      PATH: process.env.PATH,
      TEMP: process.env.TEMP,
    };
    const child = (lab = spawn(
      labPython,
      ["-B", path.join(__dirname, "lab.py")],
      { env, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] },
    ));
    notify("lab", "Freefall • starting offline test");
    require("node:readline")
      .createInterface({ input: child.stdout })
      .on("line", (s) => {
        if (lab === child && s.length < 120) notify("lab", s);
      });
    child.on("error", () => {
      if (lab === child) {
        lab = null;
        notify("error", "Freefall environment unavailable");
      }
    });
    child.on("exit", (code) => {
      if (lab === child) {
        lab = null;
        notify(
          code ? "error" : "done",
          code ? "Freefall test failed" : "Offline test completed",
        );
      }
    });
  }
  let lastSite,
    expires = 0;
  async function web(text, chained = false) {
    if (
      require("./commands").declinedAction(text) ||
      adapter.personal?.(text) ||
      require("./task-plan").planRequest(text) ||
      // A plain "open YouTube" stays here, so "usme X search karo" can follow.
      (require("./desktop-voice").desktopRequest(text) && !search(text))
    )
      return false;
    const dest = search(text, Date.now() < expires ? lastSite : undefined);
    if (!dest) return false;
    if (openingPage || adapter.state().active) {
      notify("error", "Finish the current task first.");
      return "blocked";
    }
    if (!chained) adapter.dropChain?.();
    if (dest === "query") {
      show();
      w.webContents.send(
        "potato:transcript",
        /google/i.test(text) ? "Google par " : "YouTube par ",
      );
      notify(
        "error",
        "Enter your search after the site name, then press Send.",
      );
      return "blocked";
    }
    const id = generation;
    openingPage = true;
    adapter.webCommand?.();
    try {
      // The site is open already: use that tab instead of a new one.
      const reused = await adapter.reusePage?.(dest);
      if (id !== generation) return "blocked";
      const where = reused ? "the tab that was open" : await openPage(dest);
      if (id === generation) {
        adapter.opened?.(dest, where);
        lastSite = dest.startsWith("https://www.youtube.com/")
          ? "youtube"
          : "google";
        expires = Date.now() + 120000;
        notify("done", "Opened " + lastSite + " in " + where);
        return "opened";
      }
    } catch {
      if (id === generation)
        notify("error", "Browser action interrupted. Check the active window.");
    } finally {
      openingPage = false;
    }
    return "blocked";
  }
  ipcMain.handle("potato:action", async (e, op, data) => {
    if (
      w.isDestroyed() ||
      e.sender !== w.webContents ||
      e.senderFrame !== w.webContents.mainFrame
    )
      return;
    if (op === "state") return state();
    if (op === "owner") {
      try {
        return await teach(data);
      } catch (error) {
        return error.message;
      }
    }
    if (op === "account") {
      // The page only names an account. It never supplies an address.
      if (typeof data !== "string" || !Object.hasOwn(accounts, data)) return;
      if (openingPage || adapter.state().active)
        return "Finish the current task first.";
      const where = await openPage(accounts[data]).catch(() => null);
      if (!where)
        return "The page couldn’t open. Check that Chrome is installed.";
      notify("done", "Opened in " + where + ". Sign in there if it asks.");
      return state();
    }
    if (op === "chats") return adapter.chats();
    if (op === "clearChats") return adapter.clearChats();
    if (windows && w.isFocused() && ["micPrivacy", "micSound"].includes(op)) {
      await shell.openExternal(
        op === "micPrivacy"
          ? "ms-settings:privacy-microphone"
          : "ms-settings:sound",
      );
      return;
    }
    if (op === "studio") {
      if (!w.isFocused()) return "Bring Potato to the front to manage tasks.";
      try {
        await adapter.studio(data);
        return state();
      } catch (error) {
        return error.code
          ? "Could not save. Check your Documents folder."
          : error.message;
      }
    }
    if (
      [
        "chooseFile",
        "showFile",
        "forgetFile",
        "routine",
        "mousePause",
        "spaceShortcuts",
        "smartMouse",
        "rememberChats",
        "forgetMemory",
        "shareDesktop",
        "chatAudio",
        "micDevice",
      ].includes(op)
    ) {
      if (!w.isFocused() || adapter.state().active || occupied())
        return "Stop the current task first.";
      await adapter.taskSetting(op, data, w);
      return state();
    }
    if (["keys", "showKey", "removeKey"].includes(op)) {
      if (op === "keys") return { keys: adapter.keys() };
      if (!w.isFocused() || typeof data !== "string") return;
      if (op === "removeKey") adapter.removeKey(data);
      return op === "showKey"
        ? { key: adapter.keyText(data) }
        : { keys: adapter.keys() };
    }
    if (op === "scan" || op === "install" || op === "daily") {
      if (op === "daily" && typeof data === "boolean") adapter.daily(data);
      if (op === "scan") await adapter.scan();
      if (op === "install" && typeof data === "string")
        await adapter.install(data);
      return state();
    }
    if (op === "sound") {
      sound = data === true;
      fs.writeFileSync(soundPath, sound ? "on" : "off");
      if (sound) {
        chimed = 0;
        chime("on");
      }
      return state();
    }
    if (op === "liveReplies" && typeof data === "boolean" && w.isFocused()) {
      adapter.liveReplies(data);
      return state();
    }
    if (op === "speak") {
      speak = data === true;
      if (!speak && speaker) {
        speaker.kill();
        speaker = null;
      }
      notify(
        "note",
        speak ? "Spoken replies enabled for text tasks" : "Replies muted",
      );
      return;
    }
    if (
      op === "stop" ||
      (op === "send" &&
        typeof data === "string" &&
        /^(stop|ruko|रुको)$/i.test(data.trim()))
    )
      return halt();
    if (op === "wake" && data === "off") {
      wakeMode = null;
      resting = true;
      saveWake("off");
      return halt();
    }
    if (op === "quit") return app.quit();
    if (
      op === "send" &&
      typeof data === "string" &&
      data.length <= 5000 &&
      adapter.queueFollowUp(data)
    )
      return;
    if (teaching) return "Finish teaching Potato your voice first.";
    if (openingPage || lab || dictation || pending || adapter.state().active)
      return "Stop the current task first.";
    if (op === "send") aloud = false;
    if (op === "bar") {
      adapter.toggleBar();
      return state();
    }
    if (op === "wake") {
      if (listener) return;
      const cloud = data === "live";
      if (cloud && !adapter.state().direct)
        return "Connect a direct voice provider first.";
      if (speaker) {
        speaker.kill();
        speaker = null;
      }
      misfires = 0;
      resting = false;
      wakeMode = cloud ? "live" : "local";
      saveWake(wakeMode);
      enableWake(cloud);
      return;
    }
    if (listener) {
      disableWake();
      notify("sync", "Wake listening paused");
    }
    if (op === "voice-settings") {
      await adapter.panel("voice");
      return;
    }
    if (op === "dictate" || op === "voice") {
      if (speaker) {
        speaker.kill();
        speaker = null;
      }
      // On a Mac, dictate() only says that Windows dictation isn't there.
      if (dictationFor(op, adapter.state().direct)) {
        dictate();
        return;
      }
    }
    if (op === "demo") {
      demo();
      return;
    }
    if (!["voice", "ai", "main", "ask", "send", "key", "server"].includes(op))
      return;
    const id = ++generation;
    const text = op === "send" && typeof data === "string" ? data.trim() : "";
    if (op === "send" && (!text || text.length > 5000))
      return "Use a command up to 5,000 characters.";
    if (op === "send" && (await web(text))) return;
    if (["main", "ai", "ask", "key", "server"].includes(op)) {
      await adapter.panel(op);
      return;
    }
    notify("route", op === "voice" ? "Voice requested" : "Command submitted");
    // Keep foreground permission until Windows has activated the chosen app.
    // Minimizing first can hand the keyboard to an unrelated window.
    if (op === "send" && adapter.directOpen(text)) {
      await adapter.dispatch(op, text);
      return;
    }
    w.minimize();
    await new Promise((r) => setTimeout(r, 360));
    if (id === generation && !w.isDestroyed()) await adapter.dispatch(op, text);
  });
  w.once("closed", () => {
    clearInterval(watch);
    wakeMode = null;
    disableWake();
    if (speaker) speaker.kill();
    if (dictation) dictation.kill();
    if (lab) lab.kill();
    clearTimeout(fade);
    app.quit();
  });
  w.once("ready-to-show", () => {
    if (!adapter.hidden) show();
    // At login keep the real dashboard available without taking focus.
    else if (windows && !adapter.trayOnly) w.minimize();
    drawn();
  });
  // The window can be drawn before its page listens. Wait for both, or the
  // first message is lost.
  let drawn;
  Promise.all([
    new Promise((resolve) => (drawn = resolve)),
    new Promise((resolve) => w.webContents.once("did-finish-load", resolve)),
  ]).then(() => {
    if (w.isDestroyed()) return;
    notify("ready", "Windows controller ready");
    if (windows)
      try {
        const saved = fs.readFileSync(wakePath, "utf8").trim();
        if (["live", "local"].includes(saved)) wakeMode = saved;
      } catch {}
  });
  w.loadFile(path.join(__dirname, "potato.html"));
  const occupied = () =>
    !!(openingPage || lab || dictation || pending || speaker);
  return {
    notify,
    show,
    speakReply,
    web,
    window: w,
    occupied,
    halt,
    listen,
    acknowledge: () => chime("complete"),
  };
}
module.exports = {
  start,
  openPage,
  accounts,
  translateCommand,
  search,
  splitCommand,
  followUp,
  chrome,
};
