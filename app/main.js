const {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  Notification,
  ipcMain,
  screen,
  desktopCapturer,
  session,
  systemPreferences,
  safeStorage,
  clipboard,
  ClipboardItem,
  Menu,
  protocol,
  nativeImage,
  powerSaveBlocker,
  shell,
} = require("electron");
// The request must survive failed session detection. Exit before registering
// provider handlers or loading saved auto-listen preferences on any fallback.
const waylandOnly = process.env.POTATO_WAYLAND_LOCAL === "1";
const linux = process.platform === "linux";
const driver = linux ? require("./linux").linux() : require("./native");
const { wayland } = driver;
const theme = require("./theme");
const { sizes: dotSizes } = require("./dot-cursor");
if (waylandOnly && !wayland) {
  console.error(
    "POTATO_WAYLAND_LOCAL requires a niri or Sway Wayland session.",
  );
  return app.exit(1);
}

const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { setTimeout: delay } = require("node:timers/promises");
const {
  languageCatalog,
  languageCode,
  languageInstructions,
  whisperLanguage,
} = require("./languages");
const {
  LocalCommands,
  declinedAction,
  correctedLaunch,
  folders,
  programs,
  validate,
  local,
} = require("./commands");
const {
  isWindowsApp,
  missingApp,
  openWindowsApp,
  loadStoreApps,
  refreshApplications,
  storeId,
} = require("./windows-apps");
const Live = require("./realtime");
const { Gemini } = require("./gemini");
const LocalVision = require("./local-vision");
const MiniCPM = require("./minicpm");
const { Vercel, CustomGateway, gatewayModels } = require("./vercel");
const { DeepSeek, deepseekModels } = require("./deepseek");
const {
  ready,
  discover,
  transcribe,
  endpoint,
  usePackagedWhisper,
  WhisperUnavailable,
} = require("./local-services");
const { WhisperServer } = require("./whisper");
const { Subscription, Server } = require("./codex");
const { OpenRouter, OpenRouterText, catalog } = require("./openrouter");
const { OpenAI, Google } = require("./openai");
const { TrustedRouter, trustedRouterModels } = require("./trustedrouter");
const { AIMLAPI, aimlapiModels } = require("./aimlapi");
const {
  takeProviderEnvironment,
  availableKey,
  modelSettings,
  credentials,
  readKey,
  savedKey,
  savedKeys,
  saveConfig,
  sharesControls,
  codexModels,
  liveModels,
  slots,
} = require("./providers");
const { setOption } = require("./options");
const { checkKey, inspectServer } = require("./connections");
const {
  connectReply,
  trouble,
  unanswered,
  unsure,
  kind: troubleKind,
} = require("./trouble");
const { serviceName, isLive } = require("./ai");
const { Hotkey, labels } = require("./hotkey");
const { watchDoubleSpace } = require("./double-space");
const { Island, spaceAction, haptic } = require("./island");
const { useConnectorFolder, installConnector } = require("./connector");
const codex = require("./codex");
const { OnDevice } = require("./on-device");
const { Setup } = require("./setup-window");
const { Presence } = require("./presence");
const { normalizeBaseUrl } = require("./gateway-url");
const { Updates } = require("./updates");
const { permissions, requestMicrophone, OldAccess } = require("./permissions");
const {
  compact,
  islandLimits,
  islandSize,
  BarBounds,
} = require("./bar-bounds");
const { Visibility, watchActiveWindow } = require("./visibility");
const {
  Guard,
  Changed,
  needsReview,
  missedClick,
  renamed,
} = require("./controls/guard");
const { humanPath, settleBeforeClick, wheelPath } = require("./motion");
const { Answer } = require("./controls/answer");
const { frontApp } = require("./controls/front");
const {
  browserName,
  closeTabs,
  openTab,
  navigateTab,
  emptyTab,
  moveTabPointer,
} = require("./browser-tabs");
const {
  Player,
  videoPage,
  asksPause,
  aboutVideo,
  wrongAboutVideo,
  describe: describeVideo,
} = require("./player");
const { checkOpened, knownWindow, matchesApp } = require("./open-check");
const {
  Desktop,
  taskbarButton,
  strayTaskbar,
  onTaskbar,
} = require("./desktop-state");
const { Journal } = require("./journal");
// Potato's own windows are never in the list.
const ownNames = () =>
  [
    process.execPath && path.basename(process.execPath),
    app.getName?.(),
    "app.potato.desktop",
  ].filter(Boolean);
let openWindows;
const desktop = () =>
  (openWindows ??= new Desktop({
    platform: process.platform,
    self: ownNames(),
  }));
const journal = new Journal();
function rememberAction(text) {
  if (config.shareDesktop === true) journal.add(text);
}
const {
  operations,
  planWindow,
  minimizeAll,
  layoutWindow,
  windowTarget,
  apps: windowApps,
  dragToEdge,
} = require("./window-control");
const { Layouts, layoutArea } = require("./layout");
const { StopKey } = require("./stop-key");
const { desktopRequest: basicDesktop } = require("./desktop-voice");
const {
  planRequest,
  heading,
  uncertain,
  resumable,
  unresolved,
} = require("./task-plan");
const { identify, closeVision, readNear } = require("./visual-target");
const { glide, track, pageWheel, clickReload } = require("./pointer-tracking");
const { ContextMemory } = require("./context-memory");
const memory = new ContextMemory();
const { Attempts, Progress, semantic } = require("./evidence");
const { Studio } = require("./studio");
const attempts = new Attempts();
const modelBatches = new WeakSet();
let lastLaunch;
function rememberLaunch(name) {
  if (process.platform === "win32" && knownWindow(name)) {
    const handle = driver.active?.();
    lastLaunch = handle
      ? { handle, name, until: performance.now() + 20000 }
      : undefined;
  } else lastLaunch = undefined;
}
const studio = new Studio();
const choice = new (require("./control-choice").ControlChoice)();
const desktopRequest = (text) =>
  choice.match(text) ||
  (!numbers.active && profileChoice.match(text)) ||
  studio.parse(text) ||
  studio.prefer(planRequest(text) || basicDesktop(text), text);
let planProgress,
  pendingPlan,
  memoryInput = "";
function showPlan(value) {
  planProgress = value;
  hub?.notify("sync");
}
const layouts = new Layouts();
const { TaskFiles, windowsChooser, gmailURL } = require("./task-files");
const taskFiles = new TaskFiles((name) => app.getPath(name));
const { Recorder } = require("./recorder");
const { Sidebar } = require("./sidebar");
const { Snip } = require("./snip");
const { Clips, scheme: clipScheme } = require("./clips");
const recorder = new Recorder({
  ipc: ipcMain,
  folder: () => app.getPath("videos"),
  open: ({ width, height }) => {
    const { workArea } = screen.getPrimaryDisplay();
    const win = new BrowserWindow({
      width,
      height,
      x: workArea.x + workArea.width - width - 16,
      y: workArea.y + 16,
      frame: false,
      transparent: true,
      resizable: false,
      maximizable: false,
      hasShadow: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      show: false,
      title: "Potato is recording",
      webPreferences: {
        preload: path.join(__dirname, "recorder-preload.js"),
        sandbox: true,
        contextIsolation: true,
        backgroundThrottling: false,
        autoplayPolicy: "no-user-gesture-required",
      },
    });
    win.setAlwaysOnTop(true, "screen-saver");
    // The timer is for the person. It isn't part of the video.
    win.setContentProtection(true);
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    // Never take the keyboard from the app that is being recorded.
    win.once("ready-to-show", () => win.showInactive());
    win.loadFile(path.join(__dirname, "recorder.html"));
    return win;
  },
  awake: () => {
    const id = powerSaveBlocker.start("prevent-display-sleep");
    return () => powerSaveBlocker.stop(id);
  },
  changed: () => sidebar.refresh(),
  finished: ({ file, problem, note }) => {
    const text = [
      file ? "Recording saved in Videos: " + path.basename(file) : "",
      problem,
      note,
    ]
      .filter(Boolean)
      .join(". ");
    if (!text) return;
    hub?.notify(problem && !file ? "error" : "step", text);
    tell(text, file);
  },
});
// The small bar in the corner, on Windows, whenever the big one is closed.
const hasSidebar = () =>
  process.platform === "win32" && config.sidebar?.off !== true;
function smallWindow(file, bounds, options) {
  const win = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    title: "Potato",
    ...options,
    webPreferences: {
      preload: path.join(__dirname, file + "-preload.js"),
      sandbox: true,
      contextIsolation: true,
    },
  });
  win.setContentProtection(true);
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, file + ".html"));
  return win;
}
const sidebar = new Sidebar({
  ipc: ipcMain,
  open: (bounds) => {
    // Without a focus of its own, the app in front keeps the keyboard.
    const win = smallWindow("sidebar", bounds, { focusable: false });
    win.setAlwaysOnTop(true, "floating");
    return win;
  },
  area: () => screen.getPrimaryDisplay().workArea,
  wanted: () =>
    hasSidebar() &&
    !!config.onboarded &&
    !!bar &&
    !bar.isDestroyed() &&
    !bar.isVisible() &&
    !visibility?.parked &&
    !snip.active,
  load: () => config.sidebar,
  save: (place) => write({ ...config, sidebar: place }),
  recording: () => recorder.since,
  labels: () => ({
    potato: tr("Open Potato"),
    video: tr("Record video"),
    stop: tr("Stop recording"),
    shot: tr("Screenshot"),
  }),
  press: (name) => {
    if (name === "potato") return void open();
    (name === "video" ? toggleRecording() : takeSnip()).catch((error) =>
      tell(error.message),
    );
  },
  menu: (win) =>
    Menu.buildFromTemplate([
      { label: tr("Open Potato"), click: () => open() },
      {
        label: tr("Hide side bar"),
        click: () => {
          setSidebar(false);
          tell(tr("The side bar is hidden. Turn it on again in Settings."));
        },
      },
    ]).popup({ window: win }),
});
function setSidebar(on) {
  const { off: _, ...place } = config.sidebar || {};
  write({ ...config, sidebar: on ? place : { ...place, off: true } });
  sidebar.sync();
  hub?.notify("sync");
}
// A short note from Windows, with the file it is about.
function tell(body, file) {
  if (!Notification.isSupported()) return;
  const notice = new Notification({ title: "Potato", body });
  if (file) notice.on("click", () => shell.showItemInFolder(file));
  notice.show();
}
const clips = new Clips({
  ipc: ipcMain,
  folder: (name) => app.getPath(name),
  explorer: () => explorer.ask({ op: "list" }, guard.signal),
  open: () => {
    // A session of its own: only this page can read clip addresses.
    const own = session.fromPartition("potato-clips");
    if (!own.protocol.isProtocolHandled("clip"))
      own.protocol.handle("clip", (request) => clips.respond(request));
    const win = new BrowserWindow({
      show: false,
      skipTaskbar: true,
      webPreferences: {
        preload: path.join(__dirname, "clips-preload.js"),
        session: own,
        sandbox: true,
        contextIsolation: true,
        backgroundThrottling: false,
      },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.loadFile(path.join(__dirname, "clips.html"));
    return win;
  },
});
async function studyClips(step) {
  const token = epoch;
  // Looking through many clips takes a while.
  live?.typingPause?.(180000);
  status(tr("Looking through your clips"));
  const result = await clips.look(step.text, guard.signal);
  if (token !== epoch) throw Error("Cancelled");
  return result;
}
async function toggleRecording() {
  if (recorder.active) await recorder.stop();
  else await recorder.start({ microphone: config.micDevice });
}
const snip = new Snip({
  ipc: ipcMain,
  open: ({ bounds }) => {
    const win = smallWindow("snip", bounds, {
      transparent: false,
      enableLargerThanScreen: true,
    });
    win.setAlwaysOnTop(true, "screen-saver");
    win.setBounds(bounds);
    return win;
  },
  grab: async ({ id, size, scaleFactor }) => {
    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: {
        width: Math.round(size.width * scaleFactor),
        height: Math.round(size.height * scaleFactor),
      },
    });
    return (
      sources.find((s) => s.display_id === String(id)) ||
      (sources.length === 1 ? sources[0] : null)
    )?.thumbnail;
  },
});
// The person chooses a part, or clicks for the whole screen.
async function takeSnip() {
  let image;
  try {
    image = await snip.choose(
      screen.getPrimaryDisplay(),
      tr(
        "Drag over what you want, or click for the whole screen. Esc cancels.",
      ),
    );
  } finally {
    sidebar.soon();
  }
  if (!image) return;
  const data = image.toDataURL();
  const { signal } = new AbortController();
  await taskFiles.save(data, undefined, signal);
  const { file } = taskFiles.current;
  lastPicture = { file, mime: "image/png" };
  const copied = await copyPicture(data).then(
    () => true,
    () => false,
  );
  rememberAction("Saved a screenshot as " + path.basename(file));
  tell(
    copied
      ? tr("Screenshot copied and saved in Pictures.")
      : tr("Screenshot saved in Pictures."),
    file,
  );
}
async function stopRecording() {
  if (!recorder.active)
    return "Nothing is being recorded right now, so there was nothing to stop.";
  const { file, problem, note } = await recorder.stop();
  if (!file) throw Error(problem || "The recording could not be saved");
  rememberAction("Saved a screen recording as " + path.basename(file));
  return ["Recording saved in Videos as " + path.basename(file), problem, note]
    .filter(Boolean)
    .join(". ");
}
// Files and folders in File Explorer, by their exact name.
const { Files, fileAction, blindDelete, pick } = require("./files");
const explorer = new Files();
const inExplorer = () =>
  process.platform === "win32" && /^explorer\.exe$/i.test(frontApp()?.id || "");
async function workOnFiles(step) {
  if (process.platform !== "win32")
    throw Error("Use the file manager on the screen instead.");
  const token = epoch;
  const { signal } = guard;
  await stepBack();
  const result = await fileAction(step, async (request) => {
    if (token !== epoch) throw Error("Cancelled");
    if (request.op !== "list") {
      if (reviewMode() !== "never" && !["open", "select"].includes(request.op))
        await allowFiles(request);
      if (token !== epoch) throw Error("Cancelled");
      status(
        tr("Working on {name}", {
          name: request.names.join(", ").slice(0, 60),
        }),
      );
      // Recycling a large folder takes Windows a while.
      live?.typingPause?.(240000);
    }
    return explorer.ask(request, signal);
  });
  if (token !== epoch) throw Error("Cancelled");
  if (step.op !== "list") {
    acted = true;
    rememberAction(result.replace(/\. (?:Checked|The screen).*$/, ""));
    await delay(300);
  }
  return result;
}
async function allowFiles({ op, names, to, known }) {
  const { response } = await dialog.showMessageBox({
    type: "question",
    message: tr("Allow this change to your files?"),
    detail:
      op.replace("_", " ") +
      ": " +
      names.join(", ").slice(0, 600) +
      (to || known ? " → " + (to || known) : ""),
    buttons: [tr("Allow"), tr("Cancel")],
    defaultId: 1,
    cancelId: 1,
  });
  if (response) throw Error("The user did not allow it. Nothing was done.");
}
// A click aimed at a name in File Explorer goes to that item in the list, never
// to a tab or the address bar with nearly the same name.
async function clickFile(step) {
  if (!step?.action?.includes("click") || !step.target || !inExplorer()) return;
  const view = await explorer.ask({ op: "list" }, guard.signal);
  const { item } = view?.items ? pick(view.items, step.target) : {};
  if (!item) return;
  const text = item.name + (item.folder ? " folder" : " file");
  if (step.action === "double_click")
    return workOnFiles({ op: "open", text }).catch((error) => {
      if (/program or a shortcut/.test(error.message)) return;
      throw error;
    });
  const result = await workOnFiles({ op: "select", text });
  return step.action === "right_click"
    ? result + " Press shift+f10 for its menu."
    : result;
}
// The picture Potato made last, for "make it blue".
let lastPicture;
async function copyPicture(data) {
  const prefix = "data:image/png;base64,";
  if (!data.startsWith(prefix)) throw Error("Expected a PNG screenshot");
  const image = new Blob([Buffer.from(data.slice(prefix.length), "base64")], {
    type: "image/png",
  });
  await clipboard.write([new ClipboardItem({ "image/png": image })]);
}
async function drawPicture(step) {
  const token = epoch;
  const { signal } = guard;
  attempts.claim(step);
  try {
    let source;
    if (step.edit) {
      const bytes =
        lastPicture &&
        (await fs.promises.readFile(lastPicture.file).catch(() => null));
      if (!bytes)
        throw Error(
          "There is no picture to change. Describe the whole picture without edit.",
        );
      source = { bytes, type: lastPicture.mime };
    }
    // A picture takes longer than any other step.
    live?.typingPause?.(90000);
    status(tr("Drawing your picture"));
    const { createPicture, pictureName } = require("./picture");
    const made = await createPicture({
      prompt: step.text,
      source,
      key: readKey("gemini", config, safeStorage, providerEnv),
      signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]),
    });
    if (token !== epoch) throw Error("Cancelled");
    const file = await taskFiles.keep(
      made.bytes,
      pictureName(step.text),
      made.type,
      signal,
    );
    lastPicture = { file, mime: made.mime };
    const failed = await shell.openPath(file);
    if (token !== epoch) throw Error("Cancelled");
    const saved = "in Pictures/Potato as " + path.basename(file);
    rememberAction("Made a picture, saved " + saved);
    return failed
      ? "The picture was made and saved " + saved + ", but couldn't be opened."
      : "The picture was made, saved " +
          saved +
          " and opened. The screen changed. Don't make it again.";
  } catch (error) {
    attempts.release();
    if (error?.name === "TimeoutError")
      throw Error("Google took too long. No picture was saved.");
    throw error;
  }
}
const { Numbers, numberCommand } = require("./controls/numbers");
const { platformAccess } = require("./controls/platform");
const { volumePresses, youtubeTitle } = require("./volume");
const { websiteFor, notLive } = require("./open-request");
const { browserPage, openInner } = require("./browser-pages");
const { openTools } = require("./browser-tools");
const {
  profileDirectory,
  ProfileChoice,
  opensChrome,
  asksProfile,
  opensAnyProfile,
} = require("./chrome-profiles");
const profileChoice = new ProfileChoice();
const videoPlayer = new Player();
const {
  keysTarget,
  keysRequest,
  chords,
  programOf,
  label,
} = require("./app-keys");
const { pointTarget } = require("./controls/map");
const { closeLabelWorker } = require("./pointing");
const { romanize } = require("./hinglish");
const { isWorkflow, managesWorkflows, workflow } = require("./workflows");
const {
  approve,
  patchMatches,
  reviewing,
  reviewCount,
} = require("./controls/review");
const { paste, pastesCode } = require("./paste");
const { portalDisplay, portalSource } = require("./gnome");
const { Login, LOGIN_FLAG } = require("./login");
const {
  pointerMode,
  movedDuringAction,
  watchWaiting,
  alignWindowsPointer,
  pointerPoint,
  waitForWindow,
  typeWindowsText,
  displayMoved,
} = require("./input-guard");
const { language, translate } = require("./i18n");
let locale = "en";
const tr = (text, values) =>
  translate(locale, text, values).replaceAll("Potato", "Potato");
const potato = require("./potato");
let hub;
let visibility;
const provider = () =>
  config.provider || availableKey(config, providerEnv) || "chatgpt";
let auth;
let chatAudioModels;
function rememberModels(models) {
  chatAudioModels = models.filter((m) => m.audio).map((m) => m.id);
  return models;
}
async function account(login) {
  auth?.close("Sign-in cancelled.");
  const client = (auth = new Server());
  try {
    const list = async () =>
      rememberModels(codexModels((await client.request("model/list")).data));
    if (await client.account()) return await list();
    if (!login) return [];
    const { authUrl, loginId } = await client.request("account/login/start", {
      type: "chatgpt",
    });
    const url = new URL(authUrl);
    if (url.origin !== "https://auth.openai.com")
      throw Error("Unexpected sign-in location.");
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Sign-in timed out. Try again.")),
        180000,
      );
      client.onError = (message) => {
        clearTimeout(timer);
        reject(Error(message));
      };
      client.onEvent = ({ method, params }) => {
        if (method !== "account/login/completed" || params.loginId !== loginId)
          return;
        clearTimeout(timer);
        if (params.success) resolve(true);
        else reject(Error("Sign-in was cancelled."));
      };
      shell.openExternal(authUrl).catch((e) => {
        clearTimeout(timer);
        reject(e);
      });
    });
    return await list();
  } finally {
    client.close();
    if (auth === client) auth = null;
  }
}
const localOnlyMessage = "Try scroll, screenshot, open or label.";
const movedTargetNote = "The target moved. No further input was sent.";
function setupHandler(name, fn) {
  if (!waylandOnly) ipcMain.handle(name, fn);
}
const shortcuts = new LocalCommands();
// Keep overlay bounds and input transparency under XWayland. Hyprland handles
// actual input and capture, including native Wayland clients.
// GNOME does the same through its desktop portal.
const compositor = Boolean(driver.hypr || driver.gnome);
if (compositor) app.commandLine.appendSwitch("ozone-platform", "x11");
// Electron selects Wayland or X11 before running this file. Let the GNOME
// relaunch pass the original environment to Potato itself, once.
const relaunch =
  driver.gnome &&
  !process.argv.includes("--stop") &&
  !process.argv.some((arg) => arg.startsWith("--ozone-platform="));
const providerEnv = relaunch ? {} : takeProviderEnvironment(process.env);
const mac = process.platform === "darwin";
const tabReader =
  process.platform === "win32"
    ? require("./controls/windows").tabReader()
    : null;
let bar,
  overlay,
  presence,
  setup,
  hotkey,
  onDevice,
  live,
  voice = false,
  awaitingMic = false,
  // When the microphone was muted, or 0. Muted, nothing said leaves Potato.
  muted = 0,
  busy = false,
  epoch = 0,
  previous,
  idleTimer,
  clearMarks,
  stopActiveWatch;
// A custom port means someone runs their own speech server.
let whisper = null;
const packagedPrograms = (name) =>
  app.isPackaged
    ? path.join(process.resourcesPath, name)
    : path.join(
        __dirname,
        "../vendor",
        name,
        (mac ? "mac" : "win") + "-" + process.arch,
      );
function packagedWhisper() {
  if (linux || process.env.POTATO_WHISPER_PORT) return;
  const server = new WhisperServer(packagedPrograms("whisper"));
  server.incomplete = !server.available();
  // Potato's small installers intentionally omit the optional voice pack.
  // Keep a damaged pack isolated from external services, but never advertise
  // it as ready. Preserve an explicit local-only choice even when unavailable.
  if (server.incomplete) {
    if (app.isPackaged) usePackagedWhisper(server);
    return;
  }
  whisper = server;
  usePackagedWhisper(server);
}
let config = {},
  configPath,
  shortcut,
  barReady = false,
  startedAtLogin = false;
// The notch island on a MacBook that has one. It hears everything the bar does.
let island, stopSpaceWatch;
const ui = (name, data) => {
  island?.ui(name, data);
  if (hub) {
    if (name === "busy" && !data) hub.notify("sync");
    if (name === "busy" && data) hub.notify("busy", "Processing request");
    if (name === "review" && data)
      hub.notify("review", "Waiting for your approval");
    if (name === "reset") hub.notify("stop", "Desktop controls stopped");
    if (name === "prefs") hub.notify("prefs");
    // The dashboard plays the mute and unmute sounds.
    if (name === "muted")
      hub.notify(
        data ? "mute" : "unmute",
        data ? "Microphone muted" : "Microphone on",
      );
    if (name === "end")
      hub.notify(
        data.kind,
        {
          done: "Task complete",
          note: planProgress?.stopped
            ? "Stopped · " +
              planProgress.completed +
              "/" +
              planProgress.total +
              " confirmed"
            : /^Incomplete · \d+\/\d+ windows/.exec(data.text)?.[0] ||
              "Action unconfirmed · Check the island",
          reply: "Response received",
          notice: island?.available
            ? "Check Potato at the top of the screen"
            : "Check the island",
          missed: "Try again",
          paused: "Paused for review",
        }[data.kind] || "Response available",
      );
  }
  return bar && !bar.isDestroyed() && bar.webContents.send("ui", name, data);
};
// What the menu says while something happens.
let doingNow = "";
// "Notepad kholo aur usme hello likho": the parts still to do, in order.
let chain = [],
  chainTimer,
  chainId = 0,
  lastPart = "";
const status = (text) => {
  if (planProgress?.running && !text.startsWith("Window "))
    text = planProgress.index + "/" + planProgress.total + " · " + text;
  doingNow = text;
  ui("status", text);
};
// One tap on Space mutes Potato while it listens, and another unmutes it. The
// microphone stays open, so unmuting is instant, but what it hears goes
// nowhere: not to the AI, the question's answer or the island's voice.
function setMuted(on) {
  if (on && !voice) return;
  if (on === !!muted) return;
  muted = on ? performance.now() : 0;
  ui("muted", on);
  haptic();
}
// Potato's own key presses reach the same keyboard state as the person's. A
// Space that Potato sends (to pause a video, say) mustn't mute or stop it.
let ownKeysUntil = 0;
async function ownKeys(send) {
  ownKeysUntil = Infinity;
  try {
    return await send();
  } finally {
    ownKeysUntil = performance.now() + 700;
  }
}
// Show how a request ended: “done”, “reply”, “paused”, “missed” or “notice”.
// Each step shows on the dashboard and in the island.
function stepNote(text) {
  hub?.notify("step", text);
  island?.ui("status", text);
}
// On a MacBook with a notch Potato listens and works from the island, and the
// floating bar opens only when asked for by name: its shortcut or Floating
// controls. Other Macs and Windows keep the bar.
function islandReady() {
  return !!(island?.available && config.onboarded && configured());
}
function islandListens() {
  return islandReady() && config.voice !== false && hearsDirectly();
}
// The bar makes way for the island. A bar with the keyboard waits until it
// has handed it back, or the keys would go nowhere.
function stepAside() {
  if (!bar.isDestroyed() && bar.isVisible() && !bar.isFocused()) bar.hide();
}
// The app in front keeps the keyboard while Potato listens from the island.
function listenOnIsland() {
  stepAside();
  previous = driver.active?.();
  ui("prepare");
  ui("listen");
}
function end(kind, data) {
  ui("end", {
    kind,
    ...(kind === "notice" ? { notice: data } : { text: data }),
  });
  // The practice in setup moves on when a request has worked.
  setup?.ended(kind);
}
// Potato answers that an AI is needed. It isn't a finished request, so it
// doesn't count in setup's practice and isn't kept with the chats.
function askToConnect(answer) {
  ui("end", { kind: "reply", ...answer });
  // The main window shows the words too, not only that there is a reply.
  hub?.notify("reply", answer.text);
  hub?.speakReply(answer.text);
}
// Messages reach us translated. Keep the original to tell what went wrong.
const originals = new Map();
const trace = (text, values) => {
  const out = tr(text, values);
  if (originals.size > 200) originals.clear();
  originals.set(out, text);
  return out;
};
// The request as it was typed or heard, so nobody has to repeat it.
let request = "",
  acted = false;
function problem(message) {
  const original = originals.get(message) || message;
  if (original === "Action cancelled") {
    if (!answered || answered.why === "stop") return;
    return end("notice", unanswered(answered.why, answered.effect, tr));
  }
  if (original === "Paused · You took control")
    return end("paused", tr("Paused. You took over."));
  // There is nothing to carry on, set up or switch to in local-only mode.
  if (waylandOnly)
    return end("notice", {
      title: tr(
        original.startsWith("Paused · ") ? "Paused" : "That didn’t work",
      ),
      text: original.startsWith("Paused · ")
        ? tr(message).replace(/^[^·]+· /, "")
        : tr(message),
      right: { label: tr("OK"), act: "dismiss" },
    });
  if (original.startsWith("Paused · ") || original === "Cancelled")
    return end("notice", {
      title: tr("Paused"),
      text: tr(message).replace(/^[^·]+· /, ""),
      left: { label: tr("Stop"), act: "dismiss" },
      right: { label: tr("Carry on"), act: "carry" },
    });
  const page = trouble(message, {
    original,
    connection: provider(),
    platform: process.platform,
    tr,
  });
  const answer = connectReply(page.id, { connection: provider(), tr });
  if (answer) askToConnect(answer);
  else end("notice", page);
}
const primary = () => screen.getPrimaryDisplay();
// On GNOME the person picks which display to share.
const shared = () => {
  if (!driver.gnome) return primary();
  const display = portalDisplay(screen.getAllDisplays(), driver.portal.bounds);
  if (!display) throw Error("Can't verify the display selected in GNOME.");
  return display;
};
const apiKey = () => readKey(provider(), config, safeStorage, providerEnv);
const guard = new Guard({
  access: platformAccess(tabReader),
  bounds: () => {
    if (
      compositor ||
      (mac && !systemPreferences.isTrustedAccessibilityClient(false))
    )
      return null;
    const display = primary();
    if (mac) return display.bounds;
    if (linux && display.scaleFactor !== 1) return null;
    return linux
      ? display.bounds
      : screen.dipToScreenRect(null, display.bounds);
  },
  showLabel: mark,
  read: () => media("frame"),
  readText: (step, signal) =>
    readNear(step, signal, (area) => media("crop", area)),
  activeWindow: () => driver.active?.(),
  front: frontApp,
  approve: async (proposal) => {
    let keyboard = false;
    const spoken = await canHearAnswer(proposal.signal);
    const display = shared();
    // With a notch the question drops from the island, unless the bar is up,
    // or was put aside for a picture and comes back for the question, or Potato
    // works on another display.
    const notch =
      island?.available &&
      !bar.isVisible() &&
      !visibility?.parked &&
      island.anchor();
    const atIsland = !!notch && notch.display.id === display.id;
    const allowed = await approve(proposal, tr, {
      locale,
      display,
      anchor: driver.gnome ? undefined : atIsland ? notch : layout.anchor(),
      island: atIsland,
      globalKeys: !driver.gnome,
      listen: spoken ? listenForAnswer : undefined,
      onEnd: (why, question) => {
        answered = { why, question, effect: proposal.kind };
      },
      onStop: () => stop(),
      onVisible: (visible) => {
        ui("review", visible);
        visibility.review(visible);
      },
      onShortcut: () => {
        keyboard = true;
      },
    });
    if (allowed && keyboard && driver.waitForApprovalRelease) {
      const origin = screen.getCursorScreenPoint();
      const window = driver.active();
      await driver.waitForApprovalRelease({
        signal: proposal.signal,
        interrupted: () =>
          bar.isDestroyed() ||
          bar.isFocused() ||
          !window ||
          driver.active() !== window ||
          movedDuringAction(pauseMode(), origin, screen.getCursorScreenPoint()),
      });
    }
    // The click on Allow belongs to the review. Subsequent input still pauses.
    if (allowed && driver.gnome && !proposal.signal.aborted)
      await driver.reviewed();
    return allowed;
  },
  reviewMode,
  patchMatches: comparePatch,
});
// Potato asks before it pays, sends, deletes or runs something, unless
// someone chose another level in Settings.
// Someone who allowed everything wants no pause for the mouse either.
function pauseMode() {
  return reviewMode() === "never" ? "off" : chosenPause();
}
// Pausing for the mouse is a choice. On Windows it is off until someone asks.
function chosenPause() {
  return pointerMode(
    config.pointerMode ?? (process.platform === "win32" ? "off" : undefined),
  );
}
function reviewMode() {
  return config.reviewMode || "matters";
}
// The answer to a question is always recognized on this computer. Without a
// speech server here, people click or use the keys. It never goes to an AI.
let answer, answered;
async function canHearAnswer(signal) {
  if (!voice || !whisperLanguage(config.language)) return false;
  return Promise.race([
    ready("whisper", fetch, signal).then(
      () => true,
      () => false,
    ),
    delay(600).then(() => false),
  ]);
}
function listenForAnswer({ words, answer: reply, level }) {
  const language = languageCode(config.language);
  const heard = new Answer({
    rate: live?.rate || 24000,
    words,
    level,
    answer: reply,
    transcribe: (audio, signal) =>
      transcribe(audio, fetch, signal, language, tr),
  });
  answer = heard;
  return {
    close() {
      heard.close();
      if (answer === heard) answer = null;
    },
  };
}
const numbers = new Numbers({
  guard,
  size: () => primary().bounds,
  show: (points) => mark({ action: "numbers", points }),
  hide: clearOverlay,
  click: (step) => act([step]),
  expire: () => {
    stopper.sync();
    if (!busy) end("note", tr("Numbers hidden."));
  },
});
let numberedEpoch;
async function navigate(command) {
  shortcuts.reset();
  if (command === "show" && voice && !live?.speech?.recognize)
    return tr("Stop live sharing before showing numbers.");
  const token = (numberedEpoch = epoch);
  try {
    if (command === "show" || Number.isInteger(command)) visibility.park();
    return tr(await numbers.run(command));
  } finally {
    if (numberedEpoch === token) numberedEpoch = undefined;
  }
}
const permissionState = () =>
  permissions(
    process.platform,
    systemPreferences,
    driver.hypr,
    undefined,
    undefined,
    driver.gnome,
  );
const login = new Login({ app });
const updates = new Updates({
  tr,
  app,
  shell,
  Notification,
  busy: () => busy || voice || reviewing() || hub?.occupied(),
  beforeRestart: () => stop(),
  // The bar asks, so the answer is one of its two buttons.
  ask: async ({ title, text, action }) => {
    await show();
    confirmUpdate?.(false);
    return new Promise((resolve) => {
      confirmUpdate = resolve;
      end("notice", {
        title,
        text,
        ...(action && { left: { label: tr("Later"), act: "dismiss" } }),
        right: action
          ? { label: action, act: "update" }
          : { label: tr("OK"), act: "dismiss" },
      });
    });
  },
  progress: (text, percent) => {
    updateProgress = text;
    if (percent !== undefined)
      ui("update", { title: text, text: tr("You can keep working."), percent });
    refreshSettings();
  },
});
let updateProgress = "";
updates.changed = () => hub?.notify("updates");
updates.announce = (version) => {
  if (!Notification.isSupported()) return;
  const notice = new Notification({
    title: "Potato " + version + " is available",
    body: "Open Potato to review the update.",
  });
  notice.on("click", () => hub?.show());
  notice.show();
};
function scheduleUpdates() {
  updates.schedule(config.automaticUpdates !== false, () => updates.scan(true));
}
// Name GitHub before the first daily check. The bar shows this only when it
// has nothing else to say, so it comes back until someone answers.
function tellAboutUpdates() {
  if (hub) return;
  if (waylandOnly || !config.onboarded || setup?.active) return;
  if (!updates.shouldTell(config.automaticUpdates)) return;
  ui("offer", {
    title: tr("Potato checks for updates"),
    text: tr(
      "Once a day, it asks GitHub if there’s a new version. GitHub sees your internet address, but nothing you say or do.",
    ),
    left: { label: tr("Turn off"), act: "daily:off" },
    right: { label: tr("Keep on"), act: "daily:on" },
  });
}
async function checkForUpdates() {
  if (hub) {
    hub.show();
    return updates.scan();
  }
  await updates.check();
}
function write(next) {
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
}
// The text of a setting's window never decides more than that setting.
function change(name, value) {
  const next = setOption(config, name, value);
  // Sharing names is a choice for the current AI. Voice off means off.
  if (name === "voice" && !value) next.autoListen = false;
  if (name === "autoListen" && value && config.voice === false)
    throw Error("Turn on Voice first.");
  write(next);
  if (name === "automaticUpdates") scheduleUpdates();
  if (name === "show") applyPresence();
  if (name === "cursorSize") showDotCursor();
  // These shape a session, so the next request starts a new one.
  if (
    [
      "language",
      "outputVoice",
      "preferences",
      "speed",
      "localVoice",
      "voice",
      "reviewMode",
    ].includes(name)
  )
    stop();
  refreshSettings();
  return settings();
}
function settings() {
  if (waylandOnly)
    return {
      wayland: true,
      locale,
      platform: process.platform,
      language: languageCode(config.language),
      languages: languageCatalog(),
    };
  // A broken autostart path must not stop the rest of Settings from loading.
  const loginStatus = login.status();
  const connection = provider();
  return {
    ...theme.state(),
    cursorSize: cursorSize(),
    cursorSizes: dotSizes,
    island: islandSize(config.island),
    islandSizes: islandLimits(
      screen.getDisplayMatching(bar.getBounds()).workArea,
    ),
    version: app.getVersion(),
    packaged: app.isPackaged,
    automaticUpdates: config.automaticUpdates === true,
    updateProgress,
    provider: connection,
    configured: configured(),
    chatAudioModels,
    model: modelSettings(config, providerEnv)[connection] || chosen,
    models: modelSettings(config, providerEnv),
    locale,
    credentials: credentials(config, providerEnv),
    customBaseUrl: config.customBaseUrl || "",
    // Who turns speech into text: this computer or the AI itself.
    hears: hearsDirectly() ? "ai" : "here",
    language: languageCode(config.language),
    languages: languageCatalog(),
    preferences: config.preferences || "",
    outputVoice: chosenVoice(config.outputVoice),
    outputVoices: Object.entries(voices).map(([value, voice]) => ({
      value,
      title: voice.title,
      detail: voice.detail,
    })),
    slow: !!config.slow,
    reviewMode: reviewMode(),
    shareControls: sharesControls(config, provider()),
    // Only these desktops can name their buttons.
    controlNames: !driver.hypr && !driver.gnome,
    pointerMode: chosenPause(),
    speed: config.speed || "",
    shortcut,
    shortcutKeys: labels(shortcut),
    doubleSpace: process.platform === "win32" && spaceShortcuts(),
    shortcutFixed: !!driver.gnome,
    show: config.show || "both",
    startAtLogin: loginStatus.enabled,
    startAtLoginAvailable: loginStatus.available,
    startAtLoginError: loginStatus.error,
    startedAtLogin,
    voice: config.voice !== false,
    autoListen: !!config.autoListen,
    packagedVoice: !!whisper,
    onboarded: !!config.onboarded,
    setupStep: config.setupStep || "",
    platform: process.platform,
    hypr: !!driver.hypr,
    gnome: !!driver.gnome,
    permissions: permissionState(),
  };
}
function hearsDirectly() {
  const id = provider();
  return (
    isLive(id) ||
    (id === "openrouter" && !!config.routerAudio) ||
    (id === "chatgpt" && !config.localVoice)
  );
}
function refreshSettings() {
  if (waylandOnly) return;
  const data = settings();
  ui("prefs", data);
  setup?.send("prefs", data);
}
// Handlers answer only Potato's own bar and setup window, never a frame
// inside them.
const ours = (event) =>
  setup?.owns(event) ||
  (bar &&
    !bar.isDestroyed() &&
    event.sender === bar.webContents &&
    event.senderFrame === bar.webContents.mainFrame);
function handle(name, fn) {
  setupHandler(name, (event, ...args) => {
    if (!ours(event)) throw Error("Unknown window.");
    return fn(...args);
  });
}
handle("set", (name, value) => {
  if (name !== "theme" && name !== "themeColor") return change(name, value);
  if (name === "theme") theme.setMode(value);
  else theme.setColor(value);
  // Only the theme changed. A drag sends many, so answer at once.
  return theme.state();
});
handle("account", (login) => account(login === true));
handle("checkUpdates", checkForUpdates);
handle("startAtLogin", (enabled) => {
  if (typeof enabled !== "boolean") throw Error("Choose on or off.");
  login.set(enabled);
  refreshSettings();
  return settings();
});
handle("openLink", (address) => {
  const url = URL.parse(address);
  if (url?.protocol !== "https:" || url.username || url.password)
    throw Error("Potato only opens secure web addresses.");
  return shell.openExternal(url.href);
});
handle("openSetup", (step) => setup.open(step));
// Setup reports where it is. Once somebody reaches the practice, Potato is
// ready to use, so closing the window there doesn't start it over next time.
const onboard = (next) => ({
  ...next,
  onboarded: true,
  reviewMode: next.reviewMode || reviewMode(),
});
function remember(step) {
  const next = setOption(config, "setupStep", step);
  write(["practice", "ready"].includes(step) ? onboard(next) : next);
  presence?.refresh();
}
handle("setup", async (action, value) => {
  if (action === "begin") return setup.begin();
  if (action === "card") return setup.card;
  if (action === "helperKind") return setup.kind;
  if (action === "helper" && ["ctl", "scr"].includes(value))
    return setup.showHelper(value);
  if (action === "listen") {
    if (!whisperLanguage(config.language)) throw Error("Typing only.");
    await ready("whisper");
    // Loading takes a moment. Never listen once they've left that screen.
    if (setup.step !== "voice") return;
    setup.startTrial();
    bar.showInactive();
    return ui("listen");
  }
  if (action === "quiet") return setup.stopTrial();
  if (action === "showBar") return show();
  if (action === "finish") {
    const next = onboard(config);
    delete next.setupStep;
    write(next);
    setup.close();
    refreshSettings();
    // They’ve read enough for now. Mention update checks next time.
    updates.later = true;
    return show();
  }
});
// ChatGPT's own sign-in program. People who already have one keep it.
handle("connector", async () => {
  try {
    return void codex.command();
  } catch {
    let last = 0;
    await installConnector({
      progress: (done, total) => {
        if (done < total && Date.now() - last < 150) return;
        last = Date.now();
        setup.send("connector", { done, total });
      },
    }).catch((error) => {
      console.error("ChatGPT connector:", error);
      throw Error(
        {
          space: "There isn’t enough free space for the ChatGPT connector.",
          changed:
            "The ChatGPT connector didn’t arrive intact, so Potato threw it away. Try again.",
        }[error.kind] ||
          "The ChatGPT connector couldn’t be downloaded. Check your internet connection.",
      );
    });
  }
});
handle("onDevice", (action) => {
  if (action === "download") onDevice.download();
  else if (action === "cancel") onDevice.cancel();
  return onDevice.state();
});
handle("shortcut", async (action, value) => {
  if (action === "record") hotkey.pause();
  else if (action === "cancel") hotkey.resume();
  else if (action === "change") {
    const result = await hotkey.change(value);
    if (result.value) {
      shortcut = result.value;
      write({ ...config, shortcut });
      hub?.notify("sync");
      refreshSettings();
    }
    return result.error ? { ...result, keys: labels(value) } : result;
  }
});
// Connect only after the service accepted the key. Until then, the AI that
// worked before stays in place.
handle("connect", async (choice) => {
  const { connection, model, key = "", address } = choice || {};
  if (typeof key !== "string" || typeof model !== "string")
    throw Error("Choose a model first.");
  const same = connection === provider() && config.provider;
  const prefs = {
    ...config,
    provider: connection,
    model,
    key: key.trim(),
    baseUrl: address ?? config.customBaseUrl,
    preferences: config.preferences || "",
    reviewMode: reviewMode(),
    // A new AI never inherits permission to listen or to read names.
    autoListen: same ? config.autoListen : false,
    shareControls: same ? config.shareControls : false,
  };
  // Check the form first, so a key is only ever sent to its own service.
  const next = saveConfig(config, prefs, safeStorage, providerEnv);
  const secret = readKey(connection, next, safeStorage, providerEnv);
  if (slots[connection] && connection !== "custom" && (key || !same))
    await checkKey(connection, model, secret).catch((error) => {
      throw error.text ? Error(tr(error.text, error.values)) : error;
    });
  // Speech stays here whenever Potato brings its own speech server.
  next.routerAudio =
    connection === "openrouter" &&
    !whisper &&
    !!routerList?.find((m) => m.id === model)?.audio;
  next.onboarded = !!config.onboarded;
  if (key && slots[connection])
    next.keyDates = { ...next.keyDates, [slots[connection]]: Date.now() };
  if (!same) {
    next.shareDesktop = false;
    journal.clear();
  }
  const before = reviewMode();
  write(next);
  chosen = "";
  stop();
  refreshSettings();
  // “Never ask” was a choice for the AI they had. Say that it ended.
  if (next.reviewMode !== before)
    end("notice", {
      title: tr("Potato asks again"),
      text: tr(
        "You switched AI, so it checks with you before anything that matters.",
      ),
      left: { label: tr("Change"), act: "settings", page: "ask" },
      right: { label: tr("OK"), act: "dismiss" },
    });
  return settings();
});
function removeKey(slot) {
  const inUse = slot === slots[provider()];
  const next = { ...config, keyDates: { ...config.keyDates } };
  if (inUse) next.autoListen = false;
  delete next[slot];
  delete next.keyDates[slot];
  write(next);
  if (inUse) stop();
  refreshSettings();
}
handle("forgetKey", () => {
  const slot = slots[provider()];
  if (slot) removeKey(slot);
  return settings();
});
handle("inspectServer", (address, key) =>
  inspectServer(
    address,
    typeof key === "string" && key ? key.trim() : readSavedServerKey(address),
  ).catch((error) => {
    throw error.text ? Error(tr(error.text, error.values)) : error;
  }),
);
// A saved key belongs to one address and is never sent to another.
function readSavedServerKey(address) {
  const next = { ...config, customBaseUrl: normalizeBaseUrl(address) };
  return readKey("custom", next, safeStorage, providerEnv) || "";
}
let routerList;
// Everything the current service offers, for people who want another model.
handle("models", async () => {
  const id = provider();
  const list = {
    openrouter: async () => (routerList = await catalog()),
    trustedrouter: trustedRouterModels,
    aimlapi: aimlapiModels,
    vercel: gatewayModels,
    deepseek: async () =>
      deepseekModels(readKey("deepseek", config, safeStorage, providerEnv)),
    chatgpt: () => account(false),
    ollama: async () =>
      (await discover("ollama", fetch, false)).models.map((id) => ({ id })),
    custom: async () =>
      (
        await inspectServer(
          config.customBaseUrl,
          readSavedServerKey(config.customBaseUrl),
        )
      ).models.filter((m) => m.sees !== false),
  }[id];
  return list ? (await list()).map((m) => ({ id: m.id })) : [];
});
const openMicrophone = () => {
  if (process.platform === "win32")
    return shell.openExternal("ms-settings:privacy-microphone");
  if (mac)
    return shell.openExternal(
      "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
    );
};
const oldAccess =
  mac && app.isPackaged
    ? new OldAccess(path.join(process.resourcesPath, "../Info.plist"))
    : null;
handle("permissions", async (action) => {
  // Only for something that's off, and only after a press on its button.
  const off = { input: "allow", screen: "allow", mic: "settings" }[action];
  const cleared =
    off && oldAccess && permissionState()[action] === off
      ? await oldAccess.clear(action)
      : false;
  if (action === "input" && mac) {
    systemPreferences.isTrustedAccessibilityClient(true);
    if (!systemPreferences.isTrustedAccessibilityClient(false))
      shell.openExternal(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
      );
  }
  if (action === "input" && driver.gnome) await testSharing();
  if (action === "screen" && mac)
    shell.openExternal(
      "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
    );
  // Ask with the system's own prompt. A “no” comes back as the new state.
  if (action === "askMic" && mac)
    await requestMicrophone(systemPreferences, null).catch(() => {});
  if (action === "mic" && mac)
    // With the old entry gone, macOS can ask again in its own window.
    await requestMicrophone(
      systemPreferences,
      cleared && permissionState().mic === "allow" ? null : openMicrophone,
    ).catch(() => {});
  if (action === "mic" && process.platform === "win32")
    shell.openExternal("ms-settings:privacy-microphone");
  return permissionState();
});
// One check for everything. The picture is measured here and then dropped.
handle("testAccess", async () => {
  if (driver.gnome) await testSharing();
  const frame = await media("frame");
  const image = nativeImage.createFromDataURL(frame);
  if (image.isEmpty()) throw Error("Potato couldn’t see the screen.");
  if (!busy && !voice) ui("release");
  const state = permissionState();
  if (config.voice !== false && !hearsDirectly() && !linux)
    await ready("whisper");
  refreshSettings();
  return state;
});
const layout = new BarBounds();
let sliding;
// Potato moves itself when told where. It glides there, unless Windows is set
// to show less motion.
async function moveItself(where) {
  arrive();
  const from = bar.getBounds();
  const { workArea } = screen.getDisplayMatching(from);
  const to = layout.send(
    workArea,
    where,
    islandSize(config.island),
    screen.getCursorScreenPoint(),
  );
  if (bar.isVisible() && !calmMotion()) {
    const started = performance.now();
    await new Promise((resolve) => {
      const timer = setInterval(() => {
        const part = Math.min(1, (performance.now() - started) / 320);
        if (part === 1 || bar.isDestroyed()) return arrive();
        const eased = 1 - (1 - part) ** 3;
        bar.setBounds({
          ...layout.size(),
          x: Math.round(from.x + (to.x - from.x) * eased),
          y: Math.round(from.y + (to.y - from.y) * eased),
        });
      }, 12);
      sliding = { timer, resolve };
    });
  } else bar.setBounds(to);
  if (bar.isDestroyed()) throw Error("Cancelled");
  hang();
  const at = bar.getBounds();
  const goal = layout.goal();
  if (Math.abs(at.x - goal.x) > 2 || Math.abs(at.y - goal.y) > 2)
    throw Error("Potato couldn’t move there.");
  return tr("Moved.");
}
const calmMotion = () =>
  systemPreferences.getAnimationSettings().prefersReducedMotion;
// End a glide where it was going. The bar may change size on the way.
function arrive() {
  if (!sliding) return;
  const { timer, resolve } = sliding;
  sliding = undefined;
  clearInterval(timer);
  if (!bar.isDestroyed()) bar.setBounds(layout.goal());
  resolve();
}
function position(size) {
  arrive();
  const bounds = bar.getBounds();
  const next = layout.fit(screen, bounds, size);
  if (Object.keys(next).some((key) => next[key] !== bounds[key]))
    bar.setBounds(next);
  hang();
  // macOS draws the shadow from the shape of the window's contents.
  if (mac) bar.invalidateShadow();
}
// The island is flat on top while it hangs from the edge of the screen.
function hang() {
  const at = bar.getBounds();
  ui("hang", at.y - screen.getDisplayMatching(at).workArea.y < 2);
}
// The icon, the shortcut and a second launch all lead here.
function open() {
  if (waylandOnly || config.onboarded) return show();
  if (setup.active) return setup.returnToWindow();
  return setup.open(config.setupStep || "welcome");
}
// What the menu says. Trouble comes first, with the way to fix it.
function presenceState() {
  const state = {
    tr,
    keys: labels(shortcut),
    busy: busy || reviewing(),
    listening: waylandOnly || config.voice === false ? undefined : voice,
    updates: !waylandOnly && updates.available,
    settings: !waylandOnly,
    text: tr("Ready"),
  };
  if (waylandOnly) return state;
  const off = (text, label, id) =>
    Object.assign(state, { kind: "warn", text: tr(text), fix: { id, label } });
  const { mic, input, screen } = permissionState();
  if (reviewing())
    Object.assign(state, { kind: "warn", text: tr("Waiting for you") });
  else if (busy)
    Object.assign(state, { kind: "busy", text: doingNow || tr("Working") });
  else if (voice) Object.assign(state, { kind: "busy", text: tr("Listening") });
  else if (!config.onboarded)
    off("Setup isn’t finished", tr("Finish setup"), "setup");
  else if (config.voice !== false && ["settings", "restricted"].includes(mic)) {
    off("Microphone is off", tr("Turn on microphone"), "mic");
    state.listening = undefined;
  } else if (mac && (input !== "ready" || screen !== "ready"))
    off("Some access is off", tr("Turn on access"), "access");
  return state;
}
function applyPresence() {
  presence.apply(config.show || "both");
  // The dashboard itself owns the sole Windows taskbar preview.
  if (process.platform === "win32" && hub && !hub.window.isDestroyed())
    hub.window.setSkipTaskbar(config.show === "bar");
}
function choose(id) {
  if (id === "stop") return stop();
  if (id === "quit") return app.quit();
  if (id === "updates") return checkForUpdates();
  if (id === "setup") return open();
  if (id === "access") return setup.open("access");
  if (id === "mic") return openMicrophone();
  if (id === "show") return open();
  if (id === "listen" && islandListens()) return listenOnIsland();
  show();
  if (id === "listen") ui("listen");
  if (id === "settings") ui("open", "main");
}
async function show() {
  if (!bar || bar.isDestroyed()) return;
  if (visibility) visibility.parked = false;
  if (!bar.isFocused()) {
    if (waylandOnly) {
      if (busy) stop();
      const { signal } = guard;
      const target = await wayland.target(signal).catch((error) => ({ error }));
      if (signal.aborted || bar.isDestroyed()) return;
      previous = target;
    } else previous = driver.active?.();
  }
  bar.show();
  bar.focus();
  ui("focus");
  if (waylandOnly && previous?.error) problem(previous.error.message);
  tellAboutUpdates();
}
// The bar stays above other windows, so it would cover GNOME's dialog.
async function share() {
  if (!driver.gnome) return;
  const token = epoch;
  if (!driver.ready() && bar.isVisible()) {
    visibility.parked = true;
    bar.hide();
  }
  try {
    await driver.open();
  } finally {
    // After Stop, the bar may be hidden for the next request instead.
    if (token === epoch) visibility.restore();
  }
}
// Checking the permission isn't a reason to keep sharing.
async function testSharing() {
  const token = epoch;
  try {
    await share();
    await capture();
  } finally {
    if (token === epoch) {
      if (!busy && !voice) driver.close();
      show();
    }
  }
}
async function release() {
  await share();
  if (!bar || bar.isDestroyed()) return;
  if (!bar.isFocused()) {
    if (driver.gnome) await driver.release();
    return;
  }
  if (driver.hypr) {
    await driver.release();
    return;
  }
  if (linux) {
    bar.hide();
    bar.showInactive();
    if (driver.gnome) await driver.release();
    return;
  }
  bar.blur();
  if (previous) driver.focus?.(previous);
}
// The island may have come to the front while the AI was thinking. Give the
// keyboard back to the app behind it, and say whether that worked.
async function stepBack() {
  if (!bar.isFocused()) return true;
  if (process.platform !== "win32" || pauseMode() === "sensitive") return false;
  await release();
  await delay(40);
  if (bar.isFocused()) {
    bar.hide();
    bar.showInactive();
    await delay(40);
  }
  return !bar.isFocused();
}
let stopTime = 0,
  stopTimer;
const stopper = new StopKey({
  shortcuts: globalShortcut,
  // Everything the person may want to stop: a task, a voice session, Windows
  // speech that listens or reads aloud, numbers and a waiting next part.
  active: () =>
    busy ||
    voice ||
    numbers.active ||
    !!chainTimer ||
    !!hub?.occupied() ||
    Date.now() - stopTime < 1000,
  stop: () => {
    const again = Date.now() - stopTime < 1000;
    stopTime = Date.now();
    hub ? hub.halt() : stop();
    if (again) bar.hide();
    else
      end(
        "note",
        tr("Stopped. Press {key} again to hide.", { key: stopper.name }),
      );
    clearTimeout(stopTimer);
    stopTimer = setTimeout(() => stopper.sync(), 1050);
  },
  taken: (name) =>
    console.error(
      "Another app holds the " + name + " key, so it can't stop Potato.",
    ),
});
function clearOverlay() {
  clearTimeout(clearMarks);
  if (overlay && !overlay.isDestroyed()) {
    overlay.hide();
    overlay.webContents.send("clear");
  }
}
function cancel() {
  attempts.clear();
  if (planProgress) showPlan(null);
  memoryInput = "";
  // Whisper interrupts at speech onset, before we know the next command.
  guard.reset(numbers.active || !!choice.task);
  disarm();
  epoch++;
  ui("cancel");
  if (!numbers.active) clearOverlay();
}
function stop(message = "") {
  choice.clear();
  profileChoice.clear();
  lastLaunch = undefined;
  pendingPlan = null;
  tabReader?.stop();
  videoPlayer.stop();
  dropChain();
  numbers.clear();
  shortcuts.reset();
  clearTimeout(idleTimer);
  cancel();
  live?.close();
  live = null;
  // Ends GNOME's screen sharing. Only a new command or voice session opens it.
  driver.close?.();
  // Release the OCR pool with the session; a new one is built on demand.
  closeLabelWorker();
  closeVision();
  const listened = voice;
  voice = busy = false;
  awaitingMic = false;
  muted = 0;
  // The dashboard plays the closing chime and listens for Hey Potato again.
  if (listened) {
    hub?.notify("ended", "Voice session ended");
    haptic();
  }
  visibility?.restore();
  presence?.setToolTip("Potato");
  stopper.sync();
  ui("reset");
  if (message) problem(message);
}
function listeningTip() {
  return liveModels[provider()] || provider() === "minicpm"
    ? tr("Potato · Sharing screen and microphone")
    : tr("Potato · Listening");
}
function finish(message, kind = "done") {
  aboutScreen();
  choice.finish();
  // Hands-free: the model already heard that nothing changed and answered.
  if (planProgress?.stopped && /^Stopped at/.test(message)) kind = "note";
  else if (
    attempts.unknown ||
    (guard.unverifiedClick && reviewMode() === "never")
  ) {
    kind = "note";
    message =
      "I couldn't confirm the last action. Check the result before trying again.";
  } else if (
    guard.unverifiedClick ||
    (guard.unverified && reviewMode() !== "never")
  ) {
    kind = "notice";
    message = unsure(tr);
  }
  attempts.clear();
  if (memoryInput && kind === "done" && !uncertain(message))
    studio.learn(memoryInput);
  if (memoryInput) memory.record(memoryInput, message, kind);
  memoryInput = "";
  guard.reset(numbers.active || !!choice.task);
  visibility?.restore();
  presence?.setToolTip(voice ? listeningTip() : "Potato");
  disarm();
  busy = false;
  end(kind, message);
  if (kind === "reply" || kind === "done") hub?.speakReply(message);
  // The next part of "X kholo aur usme Y" starts once this part is done. A
  // question, a note or a problem stops the rest.
  const carryOn = kind === "done" && !message.includes("?");
  if (chain.length && carryOn && !voice) {
    scheduleNext(lastPart, 250);
  } else if (chain.length) dropChain();
  ui("busy", false);
  if (!voice) {
    stopper.sync();
    ui("release");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      live?.close();
      live = null;
    }, 90000);
  }
}
// Only monitor physical input while a model is deciding what to do.
// On a scaled Windows screen Electron rounds the pointer down, so a pointer
// that is exactly on its target can read back one pixel away.
const pointer = {
  dipToScreenPoint: (point) => screen.dipToScreenPoint(point),
  getCursorScreenPoint: () => pointerPoint(screen, driver.pointerPosition),
};
const cursor = () =>
  compositor ? driver.cursor() : pointer.getCursorScreenPoint();
let monitor,
  // What the person did while the model was still deciding, if anything.
  touched = null,
  // A click on the bar leaves a hand on the mouse. It may still drift away
  // from the button before the model has decided anything.
  settleUntil = 0;
const settleAfterBarClick = () => {
  settleUntil = performance.now() + 350;
};
function disarm() {
  clearInterval(monitor);
  monitor = null;
  touched = null;
}
// A click on Potato's own bar or on its window in front changes no other app.
function onPotato({ x, y }) {
  return [bar, BrowserWindow.getFocusedWindow()].some((w) => {
    if (!w || w.isDestroyed() || !w.isVisible()) return false;
    const b = w.getBounds();
    return x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;
  });
}
function arm() {
  disarm();
  const takeover = watchWaiting(pauseMode(), settleUntil);
  let reading = false;
  const id = (monitor = setInterval(
    async () => {
      if (reading) return;
      reading = true;
      let current;
      try {
        current = await cursor();
      } catch (e) {
        if (id === monitor) stop(e.message);
        return;
      } finally {
        reading = false;
      }
      if (id !== monitor) return;
      if (bar.isDestroyed()) return disarm();
      const why = takeover({
        point: current,
        pressing: !!driver.pressing?.() && !onPotato(current),
        typing: driver.typing(),
        focused: bar.isFocused(),
      });
      // An answer is never cut off by a click or a key in another app. Only an
      // action planned from what was on screen before it must not go ahead.
      if (why === "click" || why === "typing") touched = why;
      else if (why) {
        console.log("Paused, you took over:", why);
        live?.interrupt();
        finish(tr("Paused. You took over."), "paused");
      }
    },
    driver.hypr ? 140 : 45,
  ));
}
let requestId = 0;
const requests = new Map();
// Only the bar captures the screen. No other window may hand in a picture.
ipcMain.on("result", (event, id, value, error) => {
  if (ours(event)) requests.get(id)?.(value, error);
});
async function capture() {
  const output = await driver.monitor();
  const shot = await driver.screenshot(output.name);
  const img = driver.gnome
    ? nativeImage.createFromBitmap(shot.image, {
        width: shot.width,
        height: shot.height,
      })
    : nativeImage.createFromBuffer(shot);
  if (img.isEmpty()) throw Error("No screen image from the desktop.");
  return img;
}
// The captured screen includes our own pointer. Remember where it was for
// recent frames, so before/after comparisons leave it out.
const pointerAreas = new Map();
function pointerArea() {
  if (compositor) return null;
  const p = screen.getCursorScreenPoint(),
    b = primary().bounds;
  // An arrow pointer extends right and down from its tip. Allow large sizes.
  return {
    left: ((p.x - 8 - b.x) * 1000) / b.width,
    top: ((p.y - 8 - b.y) * 1000) / b.height,
    right: ((p.x + 44 - b.x) * 1000) / b.width,
    bottom: ((p.y + 60 - b.y) * 1000) / b.height,
  };
}
// A declaration, because the guard is created before this line runs.
function comparePatch(a, b, step, close = false) {
  return patchMatches(
    a,
    b,
    step,
    [...(pointerAreas.get(a) || []), ...(pointerAreas.get(b) || [])],
    close,
  );
}
async function media(kind, arg) {
  if (kind !== "frame") return grab(kind, arg);
  const before = pointerArea();
  const frame = await grab(kind, arg);
  if (typeof frame === "string") {
    pointerAreas.delete(frame);
    pointerAreas.set(frame, [before, pointerArea()].filter(Boolean));
    while (pointerAreas.size > 24)
      pointerAreas.delete(pointerAreas.keys().next().value);
  }
  return frame;
}
async function grab(kind, arg) {
  if (driver.gnome && kind === "record") shared();
  if (compositor && kind !== "record") {
    let img = await capture();
    const { width, height } = img.getSize();
    if (kind === "crop") {
      const x = Math.floor((width * arg.x) / 1000),
        y = Math.floor((height * arg.y) / 1000);
      return img
        .crop({
          x,
          y,
          width: Math.max(1, Math.floor((width * arg.w) / 1000)),
          height: Math.max(1, Math.floor((height * arg.h) / 1000)),
        })
        .toDataURL();
    }
    if (Math.max(width, height) > 1440)
      img = img.resize(width >= height ? { width: 1440 } : { height: 1440 });
    return "data:image/jpeg;base64," + img.toJPEG(78).toString("base64");
  }
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    const timer = setTimeout(
      () => requests.get(id)?.(null, "Screen capture timed out."),
      25000,
    );
    requests.set(id, (value, error) => {
      clearTimeout(timer);
      requests.delete(id);
      if (error) reject(Error(error));
      else resolve(value);
    });
    ui("media", { id, kind, arg, fresh: driver.gnome && kind === "record" });
  });
}
function mark(s) {
  if (!overlay || overlay.isDestroyed()) return;
  if (!overlay.isVisible()) overlay.setBounds(shared().bounds);
  overlay.showInactive();
  overlay.webContents.send("mark", s);
  clearTimeout(clearMarks);
  if (s.action !== "numbers") clearMarks = setTimeout(clearOverlay, 7000);
}
async function openProgram(name, profile) {
  if (process.platform === "win32" && name === "chrome") {
    // A profile opens directly, without the "Who's using Chrome?" window.
    const args = profile
      ? ["--profile-directory=" + profileDirectory(profile)]
      : [];
    await new Promise((ok, fail) => {
      const child = require("node:child_process").spawn(potato.chrome(), args, {
        detached: true,
        stdio: "ignore",
      });
      child.once("error", fail);
      child.once("spawn", () => {
        child.unref();
        ok();
      });
    });
    return;
  }
  if (folders.includes(name)) {
    const error = await shell.openPath(app.getPath(name));
    if (error) throw Error("Could not open the " + name + " folder.");
    return;
  }
  if (linux) return driver.launch(name);
  if (
    process.platform === "win32" &&
    isWindowsApp(name) &&
    !Object.hasOwn(programs, name)
  )
    return openWindowsApp(name);
  const target = mac
    ? programs[name]?.[0] || windowApps[name]?.[1]
    : programs[name]?.[1];
  if (!target) throw Error("Could not open that app.");
  if (mac) await promisify(execFile)("/usr/bin/open", ["-a", target]);
  else if (target.endsWith(".exe"))
    await new Promise((resolve, reject) => {
      const child = require("node:child_process").spawn(target, [], {
        detached: true,
        stdio: "ignore",
      });
      child.once("error", reject);
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
  else await shell.openExternal(target);
}
// Chrome without a profile. Returns the one to open, or the question to ask.
// Only a request to open Chrome itself asks, and only once.
async function chromeProfile() {
  const words = memoryInput || request || "";
  const step = local(words, config.language);
  const alone = step?.action === "open" && step.text === "chrome";
  const open = !!(await desktop().findApp("chrome"));
  const profile = profileChoice.decide(words, { open, alone });
  if (profile !== "ask") return { profile };
  return {
    question: profileChoice.ask(
      alone
        ? { kind: "local", step: { action: "open", text: "chrome" } }
        : undefined,
      alone && !voice ? [...chain] : [],
    ),
  };
}
// What the bar says while something happens. Never the words being typed.
function doing({ action, text }) {
  if (action === "layout") return "Arranging windows";
  if (operations.includes(action))
    return action.replace("_", " ") + " · " + text;
  if (action === "gmail_compose") return "Opening Gmail";
  if (action === "select_file") return "Selecting file";
  if (action === "close_tab") return "Closing browser tab";
  if (action === "new_tab") return "Opening a browser tab";
  if (action === "browser_reload") return "Checking the browser Reload button";
  if (action === "minimize_all") return "Minimizing app windows";
  if (action === "save_screenshot") return "Saving screenshot";
  if (action === "attach_file") return "Checking attachment";
  if (action === "create_image") return tr("Drawing your picture");
  if (action === "files") return "Working on files";
  if (action === "console") return tr("Opening {name}", { name: "Console" });
  if (action === "focus") return tr("Switching to {name}", { name: text });
  if (action === "open")
    return tr("Opening {name}", {
      name: text.replace(/^\w/, (c) => c.toUpperCase()),
    });
  return tr(
    {
      move: "Moving the mouse",
      click: "Clicking",
      double_click: "Clicking",
      right_click: "Clicking",
      type: "Typing",
      press: "Pressing keys",
      scroll: "Scrolling",
      copy_region: "Taking a screenshot",
      record: "Recording",
      drag: "Dragging",
    }[action] || "Working",
  );
}
// Connections report these steps in English. Anything else is a reply that
// is still being written.
const steps = {
  "Transcribing locally…": "Working",
  "Looking…": "Looking at your screen",
  "Thinking…": "Thinking",
  "Thinking locally…": "Thinking",
  "Checking…": "Checking the result",
  "Connecting to ChatGPT…": "Connecting to ChatGPT",
};
function progress(text) {
  if (text === "Listening…") return ui("listening");
  if (Object.hasOwn(steps, text)) return status(tr(steps[text]));
  aboutScreen();
  ui("answering", text);
}
// Potato keeps its eyes on the screen while it tells what is there.
let watchesScreen = false;
function aboutScreen() {
  const asked = memoryInput || request || "";
  const on =
    /\b(?:screen|window|page|tab|desktop|see|look|looking|read|showing|this|here)\b|स्क्रीन/iu.test(
      asked,
    );
  if (on !== watchesScreen) ui("aboutScreen", (watchesScreen = on));
}
let executing;
function spokenDesktop(text) {
  const direct = desktopRequest(text);
  if (direct) return direct;
  const step = shortcuts.peek(text, config.language);
  if (step?.action === "scroll") return { kind: "scroll", dy: step.dy };
}
async function performDesktop(task) {
  const token = epoch;
  if (task.rest) {
    // "Open Chrome and search cats" goes on once the profile is chosen.
    chain = [...task.rest];
    lastPart = "open chrome";
  }
  // Ask before the first step of a plan, not in the middle of it.
  if (
    process.platform === "win32" &&
    task.kind === "plan" &&
    task.steps.some(opensAnyProfile) &&
    !(profileChoice.chosen && (await desktop().findApp("chrome")))
  ) {
    const question = profileChoice.ask(task, voice ? [] : [...chain]);
    if (question) return question;
  }
  if (!choice.accept(task))
    return "That selection expired. Which control should I use?";
  if (task.kind === "studio") {
    memoryInput = "";
    pendingPlan = null;
    if (task.op === "history")
      return (
        memory.search(task.text) ||
        "I don't have a recent conversation about that."
      );
    if (task.op === "pin") {
      const text = memory.previous("answer");
      if (!text) return "I don't have an answer to save.";
      return studio.command({ op: "remember", name: task.name, text });
    }
    if (task.op === "run") task = studio.routine(task.name);
    else if (task.also) {
      const foreground = studio.foreground(task.also);
      await studio.command(task);
      if (token !== epoch) throw Error("Cancelled");
      const result = await performDesktop(foreground);
      return result + " Background research started in Tasks.";
    } else return studio.command(task);
  }
  if (task.kind === "resume") {
    const saved = pendingPlan;
    pendingPlan = null;
    if (!saved || saved.until < performance.now())
      return "There is no safe step to resume. What should I do next?";
    task = saved.task;
  } else pendingPlan = null;
  if (
    ["recall", "answer", "previous_app", "repeat_layout"].includes(task.kind)
  ) {
    const value = memory.previous(task.kind);
    memoryInput = "";
    if (!value) return "I don't have that in recent memory. What should I use?";
    if (task.kind === "recall" || task.kind === "answer") return value;
    task =
      task.kind === "previous_app"
        ? { kind: "local", step: { action: "open", text: value } }
        : value;
  }
  if (task.kind !== "plan") return performSingle(task);
  const { signal } = guard;
  const { steps } = task;
  const total = steps.length;
  let index = task.start || 0;
  const timeline = new Progress(steps, index);
  const current = () => {
    signal.throwIfAborted();
    if (token !== epoch) throw Error("Cancelled");
  };
  try {
    for (; index < total; index++) {
      current();
      const step = steps[index];
      const title = heading(step);
      showPlan({ ...timeline.mark(index, "running"), title });
      status(title);
      let result;
      try {
        result = await performSingle(step);
      } catch (error) {
        current();
        // Only retry a lookup known to have failed before input. Never
        // replay a click, new window, launch, file action or scroll.
        if (
          step.kind !== "local" ||
          !resumable(step) ||
          !/^No matching window is open\./.test(error.message)
        )
          throw error;
        const origin = await cursor();
        stepNote("Waiting for the requested window");
        await delay(360);
        current();
        if (
          driver.pressing?.() ||
          driver.typing() ||
          movedDuringAction(pauseMode(), origin, await cursor())
        )
          throw Error("Paused · You took control");
        current();
        result = await performSingle(step);
      }
      current();
      if (guard.unverified || guard.unverifiedClick || uncertain(result))
        throw Error(result || "Could not confirm this step.");
      timeline.mark(index, "verified");
    }
    showPlan({
      ...timeline.mark(total - 1, "verified"),
      title: "All steps complete",
      completed: total,
    });
    return "Completed " + total + " steps.";
  } catch (error) {
    if (token !== epoch || signal.aborted) throw error;
    showPlan({
      ...timeline.mark(
        index,
        guard.unverified || guard.unverifiedClick ? "unknown" : "blocked",
      ),
      title: heading(steps[index]),
      completed: index,
      stopped: true,
    });
    if (stoppedByPerson(error)) throw error;
    const safe =
      resumable(steps[index]) && !guard.unverified && !guard.unverifiedClick;
    if (safe)
      pendingPlan = {
        task: { ...task, start: index },
        until: performance.now() + 120000,
      };
    return (
      "Stopped at " +
      (index + 1) +
      "/" +
      total +
      " · " +
      heading(steps[index]) +
      ". " +
      (error.message || "Check the screen.") +
      (safe ? " Say “resume plan” within two minutes." : "")
    );
  }
}
// Open a website or a page of Windows Settings, or switch to it when it is
// already there. No screenshot and no clicking: the address is known.
async function visit({ name, url, browser, page, inner, tools }) {
  if (inner || tools) return visitInner({ name, browser, inner, tools });
  const token = epoch;
  const ensure = () => {
    if (token !== epoch) throw Error("Cancelled");
  };
  acted = true;
  status(tr("Opening {name}", { name }));
  if (url.startsWith("ms-settings:")) {
    await shell.openExternal(url);
    return "Opened " + name + ".";
  }
  if (
    process.platform === "win32" &&
    !page &&
    (!browser || browser === "chrome")
  ) {
    const open = await desktop().findSite(url);
    ensure();
    if (open && (await desktop().focus(open))) {
      rememberAction("Switched to " + name);
      return name + " was already open, so I switched to it.";
    }
    ensure();
  }
  let where = browser;
  if (process.platform === "win32" && browser && browser !== "chrome")
    await openWindowsApp(browser, { browserURL: url });
  else
    try {
      where = (await potato.openPage(url)) === "Chrome" ? "chrome" : "";
    } catch {
      // Without Chrome, the person's own browser will do.
      ensure();
      where = "";
      await shell.openExternal(url);
    }
  // A browser that was minimized can open the page without coming forward.
  if (process.platform === "win32") {
    const isFront = () => {
      const app = browserName(frontApp()?.id);
      return where ? app === where : !!app;
    };
    for (let i = 0; i < 20 && !isFront(); i++) {
      await delay(75);
      ensure();
    }
    if (!isFront()) {
      const win = (await desktop().fresh()).find((w) =>
        where ? browserName(w.app) === where : browserName(w.app),
      );
      ensure();
      if (win) await desktop().focus(win);
    }
  }
  ensure();
  rememberAction("Opened " + name);
  return "Opened " + name + ".";
}
// A page of the browser itself, such as its settings or extensions.
async function visitInner({ name, browser, inner, tools }) {
  const token = epoch;
  const check = () => {
    if (token !== epoch) throw Error("Cancelled");
    if (driver.typing() || driver.pressing?.())
      throw Error("Paused · You took control");
  };
  acted = true;
  status(tr("Opening {name}", { name }));
  const front = () => {
    const now = browserName(frontApp()?.id);
    return now ? { browser: now, handle: driver.active() } : null;
  };
  const message = await (tools ? openTools : openInner)(
    { inner, tools, browser },
    {
      front,
      // An open window of that browser, or a new one.
      bring: async (wanted) => {
        const match = (w) => {
          const found = browserName(w.app);
          return wanted ? found === wanted : !!found;
        };
        const win = (await desktop().fresh()).find(match);
        check();
        if (win) await desktop().focus(win);
        else {
          const target = wanted || "chrome";
          await openProgram(
            target,
            target === "chrome"
              ? profileChoice.chosen || profileChoice.usual()
              : undefined,
          );
        }
        for (let i = 0; i < (win ? 15 : 80); i++) {
          await delay(120);
          check();
          const now = front();
          if (now && (!wanted || now.browser === wanted)) {
            if (!win) await delay(600);
            return true;
          }
        }
        return false;
      },
      title: () => driver.activeTitle(),
      empty: emptyTab,
      read: async (probe) => {
        check();
        const view = await tabReader.read(probe);
        check();
        return view;
      },
      chord: async (keys, handle) => {
        check();
        await ownKeys(() => pressChord(keys, handle));
      },
      type: (text, handle) =>
        ownKeys(async () => {
          for (let i = 0; i < text.length; i += 16) {
            check();
            if (driver.active() !== handle)
              throw Error("The browser is no longer in front.");
            driver.type(text.slice(i, i + 16));
          }
        }),
      delay: async (ms) => {
        await delay(ms);
        check();
      },
    },
  );
  rememberAction(message.replace(/\.$/, ""));
  return message;
}
// The window in front, in the form of the window list.
async function frontWindow(list) {
  const id = String(require("koffi").address(driver.active()));
  return list.find((win) => win.id === id);
}
async function keysPlan(task) {
  if (process.platform !== "win32") return;
  const list = await desktop().fresh();
  return keysTarget(task, await frontWindow(list), list, youtubeTitle);
}
// Press one chord such as "ctrl+l" in the window that is in front now.
async function pressChord(name, target = driver.active()) {
  for (const part of name.split(" "))
    // Delete also stops Potato. Lent, it reaches the app instead.
    await stopper.lend(part, async () => {
      if (driver.typing()) throw Error("Paused · You took control");
      if (driver.active() !== target)
        throw Error("The window did not come to the front.");
      const down = [];
      try {
        for (const code of chords(part)[0]) {
          driver.key(code, true);
          down.push(code);
        }
      } finally {
        for (const code of down.reverse()) driver.key(code, false);
      }
      await delay(60);
    });
}
// The page of a video site in front, and what its video does right now.
const videoTab = () => {
  const browser = process.platform === "win32" && browserName(frontApp()?.id);
  const title = browser ? driver.activeTitle() : "";
  return videoPage(title) ? { browser, title } : null;
};
async function videoState() {
  const tab = videoTab();
  if (!tab) return null;
  const playing = await videoPlayer.ask(tab.browser);
  return { ...tab, playing, full: driver.fullScreen() };
}
// Potato's click or key stopped the video, though nobody asked for that. Start
// it again and tell the model what is true now.
async function keepPlaying(before, words) {
  if (before.playing && !asksPause(words)) await delay(300);
  let now = await videoState();
  if (!now) return "";
  let note = "";
  if (
    before.playing &&
    now.playing === false &&
    now.title === before.title &&
    !asksPause(words)
  ) {
    await videoPlayer.ask(now.browser, "play");
    await delay(300);
    now = await videoState();
    if (!now) return "";
    console.log("A click paused the video. It plays again:", !!now.playing);
    note =
      " That input paused the video" +
      (now.playing ? ", so Potato started it again" : "") +
      ". Never click on the picture of a video: to show its buttons use move.";
  }
  return note + " " + describeVideo(now);
}
// Full screen, pause and play for the video that is open, checked afterwards.
async function controlVideo(op) {
  const token = epoch;
  const ensure = () => {
    if (token !== epoch) throw Error("Cancelled");
  };
  if (!videoTab()) {
    const win = (await desktop().fresh()).find(
      (w) => browserName(w.app) && videoPage(w.title),
    );
    ensure();
    if (!win) return;
    if (!(await desktop().focus(win)))
      throw Error("The video's window did not come to the front.");
    await delay(150);
    ensure();
  }
  const before = await videoState();
  ensure();
  if (!before) return;
  acted = true;
  if (op === "pause" || op === "play") {
    const want = op === "play";
    // Without a session the page's own button has to do.
    if (before.playing === undefined) return;
    const words = want ? "playing" : "paused";
    if (before.playing === want) return "The video is already " + words + ".";
    for (let i = 0; i < 6; i++) {
      const playing = await videoPlayer.ask(before.browser, i ? "state" : op);
      ensure();
      if (playing === want) return "The video is " + words + ".";
      await delay(150);
      ensure();
    }
    return (
      "I tried, but the video is still " + (want ? "paused" : "playing") + "."
    );
  }
  const want = op === "fullscreen";
  if (before.full === want)
    return want
      ? "The video is already in full screen."
      : "The video is not in full screen.";
  status(want ? "Full screen" : "Leaving full screen");
  const became = async () => {
    for (let i = 0; i < 14; i++) {
      await delay(100);
      ensure();
      if (driver.fullScreen() === want) return true;
    }
    return false;
  };
  if (!want) {
    await pressChord("esc");
    return (await became())
      ? "The video is back to its normal size."
      : "I pressed Escape, but the video is still in full screen.";
  }
  // The key goes to the page. A player that only listens once it was clicked
  // gets one click on the picture, and then plays on as before.
  const youtube = youtubeTitle(before.title);
  if (await tabReader.player(guard.signal, !youtube)) {
    ensure();
    await pressChord("f");
    if (await became()) return "The video is in full screen.";
  }
  ensure();
  const window = driver.active();
  const middle =
    videoTab()?.title === before.title &&
    driver.scrollPoint(window, { x: -99999, y: -99999 });
  if (middle) {
    const bounds = primary().bounds,
      point = screen.screenToDipPoint(middle);
    await act(
      [
        {
          action: "click",
          x: ((point.x - bounds.x) * 1000) / bounds.width,
          y: ((point.y - bounds.y) * 1000) / bounds.height,
        },
      ],
      true,
    );
    ensure();
    await pressChord("f", window);
    const done = await became();
    if (before.playing && (await videoPlayer.ask(before.browser)) === false)
      await videoPlayer.ask(before.browser, "play");
    ensure();
    if (done) return "The video is in full screen.";
  }
  return "I couldn't switch the video to full screen. It is still in the normal window.";
}
// Open a page in the empty tab that is in front in Chrome. False means that
// there is none, and nothing was typed.
async function fillEmptyTab(url) {
  if (process.platform !== "win32" || !tabReader || !/^https:/.test(url))
    return false;
  const token = epoch;
  const check = async () => {
    if (token !== epoch) throw Error("Cancelled");
    if (driver.typing() || driver.pressing?.())
      throw Error("Paused · You took control");
  };
  // Chrome opens pages in the window that was used last.
  const win = (await desktop().fresh()).find(
    (w) => browserName(w.app) === "chrome",
  );
  if (!win || !emptyTab(win.title)) return false;
  if (!(await desktop().focus(win))) return false;
  await delay(120);
  await check();
  const view = await tabReader.read();
  const selected = view?.tabs?.filter((t) => t.selected);
  if (selected?.length !== 1 || !emptyTab(selected[0].name)) return false;
  const window = driver.active();
  await check();
  await pressChord("ctrl+l", window);
  const field = driver.focusedControl();
  const bound = async () => {
    await check();
    if (driver.active() !== window || driver.focusedControl() !== field)
      throw Error("The address field changed. Navigation stopped.");
  };
  let sent = false;
  try {
    await navigateTab(view, null, {
      url,
      reader: tabReader,
      check,
      type: (text) =>
        ownKeys(async () => {
          for (let i = 0; i < text.length; i += 16) {
            await bound();
            driver.type(text.slice(i, i + 16));
          }
        }),
      enter: () =>
        ownKeys(async () => {
          await bound();
          // Chrome may have added the rest of a page visited before.
          await pressChord("delete", window);
          await bound();
          sent = true;
          await pressChord("enter", window);
        }),
    });
  } catch (error) {
    // A slow page still loads after Enter. Never open it a second time.
    if (!sent || stoppedByPerson(error) || token !== epoch) throw error;
  }
  return true;
}
potato.openPage.reuse = async (url) => {
  try {
    return await fillEmptyTab(url);
  } catch (error) {
    if (stoppedByPerson(error) || /Cancelled/.test(error.message)) throw error;
    return false;
  }
};
// Press the keys that do this in the app they are meant for.
async function pressAppKeys(task) {
  // "Full screen" in front of a video means the video, not the browser.
  if (
    /^(?:exit |go )?full ?screen|make it full ?screen/.test(task.name || "")
  ) {
    const done =
      videoTab() &&
      (await controlVideo(/^exit/.test(task.name) ? "window" : "fullscreen"));
    if (done) return done;
  }
  const token = epoch;
  const ensure = () => {
    if (token !== epoch) throw Error("Cancelled");
  };
  // "Extensions" is a page in a browser and a panel in VS Code.
  if (!task.app && browserName(frontApp()?.id)) {
    const page =
      /^extensions$/.test(task.name) && browserPage("browser extensions");
    if (page) return visit(page);
  }
  const plan = await keysPlan(task);
  ensure();
  if (!plan)
    return (
      "I don’t know a keyboard shortcut for that here. " +
      (task.app
        ? "Open " + (label(task.app) || "YouTube") + " first."
        : "Use the controls on the screen instead.")
    );
  const isFront = () => {
    const target = driver.active();
    return target && String(require("koffi").address(target)) === plan.win.id;
  };
  acted = true;
  if (plan.win && !isFront()) {
    if (!(await desktop().focus(plan.win)) || !isFront())
      throw Error("The window did not come to the front.");
    await delay(120);
    ensure();
  }
  if (plan.player && !(await tabReader.player(guard.signal)))
    return "I can’t find the YouTube player. Open the video and ask again.";
  ensure();
  status(task.name.replace(/^./u, (c) => c.toUpperCase()));
  for (const chord of chords(plan.keys)) {
    ensure();
    // Never add keys to what the person is typing, or to another window.
    if (driver.typing()) throw Error("Paused · You took control");
    if (plan.win && !isFront())
      throw Error("The window did not come to the front.");
    const down = [];
    try {
      for (const code of chord) {
        driver.key(code, true);
        down.push(code);
      }
    } finally {
      for (const code of down.reverse()) driver.key(code, false);
    }
    await delay(90);
  }
  ensure();
  const place = plan.player ? "YouTube" : label(programOf(plan.win?.app));
  rememberAction("Used the shortcut for " + task.name);
  return tr("Done") + (place ? " · " + place : "");
}
// YouTube has its own volume keys. The laptop's keys are for a request that
// names the laptop, or when no YouTube window is open.
async function changeVolume(task) {
  if (process.platform !== "win32")
    return "Use the volume keys on your keyboard.";
  const token = epoch;
  const ensure = () => {
    if (token !== epoch) throw Error("Cancelled");
  };
  const windows =
    task.where === "laptop"
      ? []
      : (await desktop().fresh()).filter(
          (win) => browserName(win.app) && youtubeTitle(win.title),
        );
  ensure();
  acted = true;
  if (!windows.length) {
    if (task.where === "youtube")
      return "I can’t see a YouTube video. Bring its tab to the front and ask again.";
    for (const way of volumePresses(task, 2)) {
      ensure();
      for (const down of [true, false])
        driver.key(way === "up" ? 175 : 174, down);
      await delay(12);
    }
    return "Laptop volume changed.";
  }
  const win = windows[0];
  const front = () => {
    const target = driver.active();
    return target && String(require("koffi").address(target)) === win.id;
  };
  if (!front() && !(await desktop().focus(win)))
    throw Error("The YouTube window did not come to the front.");
  ensure();
  const target = driver.active();
  if (!front()) throw Error("The YouTube window did not come to the front.");
  if (!(await tabReader.player(guard.signal)))
    return "I can’t find the YouTube player. Open the video and ask again.";
  ensure();
  const presses = volumePresses(task, 5);
  for (let i = 0; i < presses.length; i += 8) {
    const result = await act(
      presses
        .slice(i, i + 8)
        .map((text) => ({ action: "press", text, effect: "none" })),
      true,
      target,
    );
    ensure();
    if (result) throw Error(result);
  }
  return task.to !== undefined
    ? "YouTube volume set to " + task.to + "%."
    : task.direction < 0
      ? "YouTube volume lowered."
      : "YouTube volume raised.";
}
async function performSingle(task) {
  const token = epoch;
  shortcuts.reset();
  numbers.clear();
  if (task.kind === "clarify") return task.message;
  if (task.kind === "move_potato") {
    acted = true;
    return moveItself(task);
  }
  if (task.kind === "calculation") {
    // Compute locally. Do not use the current contents of a calculator
    // window, which may contain unfinished work from another calculation.
    const answer = task.expression + " = " + task.result;
    if (task.show) {
      const result = await performSingle({
        kind: "local",
        step: { action: "open", text: "calculator" },
      });
      if (uncertain(result)) return answer + ". " + result;
    }
    return answer;
  }
  if (task.kind === "local") {
    const step = { ...task.step };
    if (step.action === "scroll")
      return performSingle({ kind: "scroll", dy: step.dy });
    const result = await act([step], true);
    if (step.action === "open" && result && !asksProfile(result))
      throw Error(result);
    if (token === epoch) shortcuts.completed(step);
    return result || tr("Done");
  }
  if (task.kind === "new_tab" || task.kind === "minimize_all") {
    acted = true;
    return runBatch(
      [
        {
          action: task.kind,
          browser: task.browser,
          destination: task.destination,
        },
      ],
      true,
    );
  }
  if (task.kind === "visit") return visit(task);
  if (task.kind === "keys") return pressAppKeys(task);
  if (task.kind === "browser_control" && task.op === "volume")
    return changeVolume(task);
  if (
    task.kind === "browser_control" &&
    ["pause", "play", "fullscreen", "window"].includes(task.op)
  ) {
    const done = await controlVideo(task.op);
    if (done) return done;
    if (["fullscreen", "window"].includes(task.op))
      return pressAppKeys(keysRequest("full screen"));
  }
  if (task.kind === "browser_control") {
    if (!browserName(frontApp()?.id)) return "Which browser should I use?";
    if (task.op === "reload") {
      acted = true;
      return runBatch([{ action: "browser_reload" }], true);
    }
    if (!["play", "pause", "mute", "unmute"].includes(task.op))
      return "Which player control should I use?";
    task = {
      kind: "target",
      gesture: "click",
      label: task.op,
      goal: true,
      media: true,
    };
  }
  if (task.kind === "scroll") {
    const step = {
      action: "scroll",
      dy:
        task.pages == null
          ? task.dy
          : pageWheel(
              task.pages,
              Math.max(
                120,
                (driver.activeHeight?.() || primary().workArea.height) -
                  (browserName(frontApp()?.id) ? 130 : 0),
              ),
            ),
    };
    if (planProgress?.running) {
      const expected = guard.activeWindow();
      acted = true;
      const feedback = await runBatch([step], false, async (item, check) => {
        const frame = await guard.read();
        await check();
        if (!frame || (expected && expected !== guard.activeWindow()))
          throw Error("Could not confirm the scroll window.");
        await guard.observe(frame);
        return item;
      });
      return guard.unverified || !feedback?.startsWith("The screen changed.")
        ? "No visible scroll."
        : tr("Done");
    }
    const result = await act([step], true);
    if (token === epoch && result !== movedTargetNote)
      shortcuts.completed(step);
    return result || tr("Done");
  }
  if (task.kind === "target") {
    if (task.gesture !== "move" && task.desired == null) {
      const onFile = await clickFile({
        action: task.gesture,
        target: task.label,
      });
      if (token !== epoch) throw Error("Cancelled");
      if (onFile) return onFile.replace(/ (?:The screen|Press shift).*$/, "");
    }
    // An extension's switch is on the Extensions page. Go there first.
    if (
      process.platform === "win32" &&
      (task.desired != null || task.card) &&
      /\b(?:extension|add-?on)$/.test(task.card || task.label)
    ) {
      const front = browserName(frontApp()?.id);
      if (
        !front ||
        (task.browser && task.browser !== front) ||
        !/^(?:extensions?|add-?ons?)\b/i.test(driver.activeTitle())
      ) {
        await visit(
          browserPage("open extensions in " + (task.browser || "browser")),
        );
        await delay(700);
      }
    }
    // Resolve a unique accessible name locally. Never fall back to a blind
    // click at the old cursor position when that name is missing.
    const hover = task.gesture === "move";
    const step = {
      action: hover ? "click" : task.gesture,
      target: task.label,
      goal: !!task.goal,
    };
    validate([step]);
    if (!step.target) throw Error("Name the control to click.");
    // Only a user-originated hover may be resolved by name. Tool moves
    // still require validated coordinates.
    if (hover) step.action = "move";
    acted = true;
    // Until the control is found, nothing can have been clicked.
    let found;
    const looking = guard;
    // A busy page takes longer to read than an ordinary look allows.
    looking.thorough = task.desired != null || !!task.card;
    try {
      const expected = guard.activeWindow();
      let satisfied = false;
      const result = await runBatch([step], false, async (item, check) => {
        found = await identify(
          guard,
          task,
          item,
          check,
          config.smartMouse !== false,
          stepNote,
          expected,
        );
        satisfied = found === null && (task.desired != null || task.media);
        if (hover && found) return { ...found, namedHover: true };
        return found;
      });
      if (satisfied && task.media)
        return "The player is already in that state.";
      if (satisfied) return task.desired ? "Already on." : "Already off.";
      if (hover) return result || "Pointer placed on the requested control.";
      if (guard.unverified || guard.unverifiedClick)
        return "I couldn't confirm a visible change after the click.";
      if (result === renamed) return result;
      if (result && !result.startsWith("The screen changed."))
        return "I couldn't confirm that click. Is it what you wanted?";
      return tr("Done");
    } catch (error) {
      if (stoppedByPerson(error)) throw error;
      if (
        error.code === "AMBIGUOUS_CONTROL" &&
        token === epoch &&
        !planProgress?.running
      ) {
        if (choice.offer(task, error.choices)) return error.message;
      }
      if (error.code === "STALE_CONTROL_CHOICES")
        return "The controls changed. Which one should I use?";
      if (task.media)
        return "I couldn't verify that player control. Can you show the video controls?";
      return !found || /^Nothing was (?:sent|clicked)/.test(error.recover || "")
        ? unresolved
        : "I couldn't confirm that click. Is it what you wanted?";
    } finally {
      looking.thorough = false;
    }
  }
  acted = true;
  return runBatch([{ action: "layout", task }], true);
}
async function act(steps, localOnly = false, expectedWindow) {
  validate(steps);
  if (steps[0].action === "stop_recording") return stopRecording();
  if (!steps.every((s) => ["label", "line", "box", "wait"].includes(s.action)))
    acted = true;
  return runBatch(steps, localOnly, undefined, expectedWindow);
}
// A workflow resolves names as the desktop changes. Keep ownership of the
// desktop and the expected pointer for the entire sequence, including waits.
async function runBatch(steps, localOnly, resolveStep, expectedWindow) {
  if (executing === epoch || reviewing())
    throw Error("Paused · Another action is pending.");
  const token = (executing = epoch);
  showDotCursor();
  try {
    return await execute(steps, localOnly, resolveStep, expectedWindow);
  } finally {
    if (executing === token) executing = undefined;
    // Stay a dot between the steps of one task.
    dotUntil = Date.now() + 1200;
    showDotCursor();
  }
}
async function keyboardTarget(signal, expected, check) {
  signal.throwIfAborted();
  let target;
  if (process.platform === "win32")
    target = await waitForWindow(driver.active, expected, check, delay);
  else if (driver.keyboardTarget) target = await driver.keyboardTarget(signal);
  else return null;
  signal.throwIfAborted();
  if (!target) throw new Changed(tr("Paused · The target changed. Ask again."));
  return target;
}
async function execute(steps, localOnly, resolveStep, expectedWindow) {
  const changed = touched;
  disarm();
  if (
    changed &&
    !steps.every((s) => ["label", "line", "box", "wait"].includes(s.action))
  ) {
    console.log("Paused, you took over:", changed);
    throw Error("Paused · You took control");
  }
  if (!localOnly) shortcuts.reset();
  const token = epoch;
  const { signal } = guard;
  const bounds = compositor ? await driver.monitor() : primary().bounds;
  const mode = pauseMode();
  // With the pause off on Windows, a pointer that was nudged is put back on
  // its target instead. Every click still needs the exact position.
  const realign = mode === "off" && process.platform === "win32";
  const nudged = (at, target) =>
    !realign && (at.x !== target.x || at.y !== target.y);
  let last = await cursor(),
    result = "";
  const check = async (reviewed = false) => {
    if (token !== epoch) throw Error("Cancelled");
    const current = await cursor();
    if (reviewed) last = current;
    if (token !== epoch) throw Error("Cancelled");
    const why = movedDuringAction(mode, last, current)
      ? "movement"
      : driver.typing()
        ? "typing"
        : !(await stepBack())
          ? "focus"
          : null;
    if (token !== epoch) throw Error("Cancelled");
    if (why) {
      console.log("Paused, you took over during an action:", why);
      throw Error("Paused · You took control");
    }
    return current;
  };
  // After one out-of-date look, the retried step is shown to the person.
  let askNext = false;
  let retryClick;
  let retriedIndex = -1;
  for (let index = 0; index < steps.length; index++) {
    const step = steps[index];
    let approved = false;
    let s = retryClick || step;
    const retargeted = !!retryClick;
    retryClick = null;
    let inputSent = false;
    let claimed = false;
    const claim = (item) => {
      if (!modelBatches.has(steps) || claimed) return;
      claimed = attempts.claim(item ? { ...s, target: item.name } : s);
    };
    let home, wheelTarget, wheelOrigin;
    const wheelPoint = (logical) =>
      driver.pointerPosition?.() ?? screen.dipToScreenPoint(logical);
    const wheelMoved = (point) =>
      wheelTarget && (point.x !== wheelTarget.x || point.y !== wheelTarget.y);
    const putBack = async () => {
      if (!home) return;
      const origin = home;
      home = null;
      const point = await cursor();
      // Never pull the cursor back after a takeover, drag, Stop or new turn.
      if (
        token !== epoch ||
        signal.aborted ||
        driver.pressing?.() ||
        driver.typing() ||
        point.x !== last.x ||
        point.y !== last.y
      )
        return;
      if (wheelTarget && wheelMoved(wheelPoint(point))) return;
      // A pointer resting on the taskbar shows a tip over the edge of the
      // window, which would hide the button there again before the next look.
      if (
        process.platform === "win32" &&
        onTaskbar(origin, primary().workArea) &&
        !onTaskbar(last, primary().workArea)
      )
        return;
      await driver.move(
        wheelOrigin ?? (mac ? origin : screen.dipToScreenPoint(origin)),
      );
      last = origin;
    };
    try {
      stepNote(
        doing(step) + (step.target ? " · " + step.target.slice(0, 40) : ""),
      );
      if (resolveStep && !retargeted) {
        await check();
        s = await resolveStep(step, check);
        await check();
        if (!s) continue;
        validate([s]);
      }
      // Delete takes whatever is highlighted, which may be the wrong thing.
      if (!localOnly && !resolveStep && blindDelete(s, frontApp()))
        throw Error(
          "Nothing was deleted. In File Explorer send files alone with op delete and the exact name of what the user wants deleted",
        );
      if (
        !localOnly &&
        s.action === "press" &&
        /^(?:primary|ctrl)\+w$/.test(s.text) &&
        browserName(frontApp()?.id)
      )
        s = { action: "close_tab", text: "current", effect: s.effect };
      if (
        !localOnly &&
        s.action === "press" &&
        /^(?:primary|ctrl)\+t$/.test(s.text) &&
        browserName(frontApp()?.id)
      )
        s = { action: "new_tab" };
      // A taskbar button with several windows only opens a row of previews.
      // Switch to the app itself instead.
      if (!localOnly && !resolveStep && process.platform === "win32") {
        const button = taskbarButton(s, bounds, primary().workArea);
        const named = button && local("open " + button, config.language);
        if (named?.action === "open" && windowTarget(named.text))
          s = { action: "open", text: named.text, effect: s.effect };
      }
      const a = s.action;
      if (
        process.platform === "win32" &&
        s.text === "active" &&
        operations.includes(a) &&
        lastLaunch &&
        performance.now() < lastLaunch.until &&
        /(?:^|\s)(?:it|isko|isse|ise|usko|isey|इसे|इसको|उसको|उसे)(?:\s|$)/iu.test(
          memoryInput || request,
        )
      ) {
        if (
          driver.active() !== lastLaunch.handle ||
          !matchesApp(
            lastLaunch.name,
            frontApp("win32", !!storeId(lastLaunch.name)),
          )
        )
          throw Error(
            "The last app is no longer in front. Which window should I use?",
          );
      }
      if (["new_tab", "minimize_all"].includes(a)) claim();
      if (a === "layout") {
        await check();
        if (mac && !systemPreferences.isTrustedAccessibilityClient(false))
          throw Error("Allow Accessibility in Settings to arrange apps.");
        status(doing(s));
        const single = !planProgress?.running && s.task.kind === "workspace";
        const total = single ? s.task.slots.length : 0;
        try {
          const outcome = await layouts.run(s.task, {
            check: async () => {
              await check();
              if (driver.pressing?.()) throw Error("Paused · You took control");
            },
            find: layoutWindow,
            progress: (i, n, name) => {
              const label = "Window " + i + "/" + n + " · " + name;
              if (single) {
                showPlan({
                  index: i,
                  total: n,
                  completed: i - 1,
                  title: label,
                  running: true,
                });
              }
              stepNote(label);
              status(label);
            },
            group: (name) => layoutWindow(name, process.platform, true),
            open: openProgram,
            area: (n) => layoutArea(screen, n),
          });
          if (single && token === epoch)
            showPlan({
              title: outcome,
              index: total,
              total,
              completed: total,
              outcome: "verified",
            });
          return outcome;
        } catch (error) {
          if (!single || token !== epoch || stoppedByPerson(error)) throw error;
          const count = Number(
            /^Incomplete · (\d+)\//.exec(error.message)?.[1] || 0,
          );
          showPlan({
            index: Math.min(count + 1, total),
            total,
            completed: count,
            title: count
              ? "Windows identified · Layout incomplete"
              : "Layout not confirmed",
            stopped: true,
            outcome: count ? "partial" : "blocked",
          });
          return /^Incomplete/.test(error.message)
            ? error.message
            : "Incomplete · " + error.message;
        }
      }
      if (a === "minimize_all") {
        status(doing(s));
        const ensure = async () => {
          await check();
          if (driver.pressing?.()) throw Error("Paused · You took control");
        };
        if (mac) {
          if (!systemPreferences.isTrustedAccessibilityClient(false))
            throw Error("Allow Accessibility in Settings to minimize apps.");
          return await require("./mac-layout").minimizeMacWindows(
            desktop(),
            ensure,
          );
        }
        return await minimizeAll({ check: ensure });
      }
      let launched = false;
      if (a === "new_tab") {
        await check();
        tabReader?.prepare();
        const front = browserName(frontApp()?.id);
        if (!front || (s.browser && front !== s.browser)) {
          const supported = (win) =>
            browserName(win.app) ||
            (mac &&
              {
                "google chrome": "chrome",
                "microsoft edge": "edge",
                "brave browser": "brave",
                firefox: "firefox",
                safari: "safari",
              }[win.app]);
          const previous = (await desktop().fresh()).find(
            (win) =>
              supported(win) && (!s.browser || supported(win) === s.browser),
          );
          await check();
          if (previous) {
            if (!(await desktop().focus(previous)))
              throw Error("Bring the browser to the front to open a tab.");
          } else {
            const target = s.browser || (mac ? "safari" : "chrome");
            await openProgram(target === "safari" ? "browser" : target);
            launched = true;
            for (
              let i = 0;
              i < 35 && browserName(frontApp()?.id) !== target;
              i++
            ) {
              await delay(150);
              await check();
            }
            if (browserName(frontApp()?.id) !== target)
              throw Error(
                "I couldn't verify the requested browser. Open it and try again.",
              );
          }
        }
      }
      const tabAction =
        a === "close_tab" || a === "new_tab" || a === "browser_reload";
      const tabWindow = tabAction && driver.active?.();
      const browser = tabAction && browserName(frontApp()?.id);
      if (tabAction && (!browser || (s.browser && s.browser !== browser)))
        throw Error("Bring the requested browser window to the front.");
      const inspectNext = () => {
        if (index < steps.length - 1)
          result +=
            " Remaining actions were skipped. Inspect the new screen and continue the requested task.";
      };
      if (token !== epoch) throw Error("Cancelled");
      // A model's click lands on the control it meant, not a few pixels off.
      if (
        !localOnly &&
        !retargeted &&
        a.includes("click") &&
        (s.x != null || s.target)
      ) {
        // A zoom-confirmed label has no native control to snap to. Do not
        // shift it to a neighbouring control with a similar name.
        if (!(resolveStep && s.visualOnly)) s = await guard.aim(s);
        if (token !== epoch) throw Error("Cancelled");
        if (
          s.action.includes("click") &&
          notLive(
            live?.turn?.asked || memoryInput || request,
            s.target,
            guard.aimed,
          )
        ) {
          console.log("Nothing sent, that was not the live match.");
          throw Object.assign(Error("Paused · That isn't the live match."), {
            recover:
              "Nothing was clicked: that is a recording such as highlights or a clip, and the user asked for the live match. Click only an item marked LIVE with the right teams. On JioHotstar open hotstar sports, click the small picture of that match beside the Watch Now button, check that the big banner shows LIVE and both teams, then click Watch Now. If nothing there is live, say so and ask whether they want the highlights.",
          });
        }
        const work = primary().workArea;
        if (
          process.platform === "win32" &&
          strayTaskbar(s, bounds, work, memoryInput || request)
        ) {
          const spot = screen.dipToScreenPoint({
            x: Math.round(bounds.x + (s.x * bounds.width) / 1000),
            y: Math.round(bounds.y + (s.y * bounds.height) / 1000),
          });
          // A full-screen window covers the taskbar and gets its click.
          if (driver.pointerWindow(spot) !== driver.active()) {
            // A pointer resting there shows a tip over the window's edge.
            if (onTaskbar(last, work) && !driver.pressing?.()) {
              last = {
                x: Math.round(work.x + work.width / 2),
                y: Math.round(work.y + work.height / 2),
              };
              await driver.move(screen.dipToScreenPoint(last));
            }
            console.log("Nothing sent, the click was on the taskbar.");
            throw Object.assign(
              Error("Paused · That place is on the Windows taskbar."),
              {
                recover:
                  "Nothing was clicked: that point is on the Windows taskbar, below the app. The app's window ends at y=" +
                  Math.floor(
                    ((work.y + work.height - bounds.y) * 1000) / bounds.height,
                  ) +
                  ". What you want is just above that. Look at the new screenshot, aim at the middle of it and use the exact text written on it as target.",
              },
            );
          }
        }
      }
      const pointerInput =
        a.includes("click") || a === "scroll" || a === "drag";
      if (pointerInput) sidebar.aside();
      const scopedWheel =
        a === "scroll" && process.platform === "win32" && !!driver.scrollPoint;
      const wheelWindow = scopedWheel && driver.active();
      let observed;
      if (!["label", "line", "box", "open", "record"].includes(a))
        observed = await check();
      status(doing(s));
      const windowAction = operations.includes(a)
        ? planWindow(
            s.text,
            a,
            process.platform === "win32"
              ? screen.dipToScreenRect(null, primary().workArea)
              : primary().workArea,
          )
        : null;
      // An approval can move the pointer away from the intended click.
      if ((!localOnly || hub) && a.includes("click") && s.x == null) {
        const x = ((last.x - bounds.x) * 1000) / bounds.width,
          y = ((last.y - bounds.y) * 1000) / bounds.height;
        if (!(x >= 0 && y >= 0 && x < 1000 && y < 1000))
          throw Error("Pointer outside the primary display.");
        s = { ...s, x, y };
        // For a local "click here", bind the control at the original
        // pointer instead of guessing where it went after a layout shift.
        if (localOnly && reviewMode() === "never") {
          const frame = await guard.read();
          signal.throwIfAborted();
          await guard.observe(frame);
        }
      }
      // Bind each key step before review. An earlier click may legitimately
      // select a window, but approval must never transfer to another one.
      const keys = a === "type" || a === "press";
      const observedWindow = guard.observation?.window;
      const target = keys
        ? await keyboardTarget(signal, expectedWindow || observedWindow, check)
        : null;
      if (expectedWindow && target !== expectedWindow)
        throw Error("Paused · You took control");
      if (keys && observedWindow && target !== observedWindow)
        throw new Changed();
      const field =
        keys && process.platform === "win32" ? driver.focusedControl?.() : null;
      const checkKeys = async () => {
        if (
          target &&
          process.platform !== "win32" &&
          (await keyboardTarget(signal)) !== target
        )
          throw new Changed(tr("Paused · The target changed. Ask again."));
        // A focus lookup can itself await a helper. Check takeover again.
        await check();
        if (process.platform === "win32") {
          if (!driver.active())
            await waitForWindow(driver.active, target, check, delay);
          if (
            driver.active() !== target ||
            (field && driver.focusedControl() !== field)
          )
            throw new Changed(tr("Paused · The target changed. Ask again."));
        }
      };
      let before =
        localOnly &&
        !(
          hub &&
          [
            "type",
            "press",
            "click",
            "right_click",
            "double_click",
            "record",
            "copy_region",
            "save_screenshot",
            "close_window",
            "close_tab",
          ].includes(a)
        )
          ? {}
          : await guard.before(s, check, {
              claim,
              requireReview:
                s.visualOnly === true ||
                (!!resolveStep && reviewMode() !== "never") ||
                askNext,
              usePointer:
                process.platform === "win32" ||
                (mac &&
                  !!resolveStep &&
                  config.smartMouse !== false &&
                  !!s.target),
            });
      if (token !== epoch) throw Error("Cancelled");
      approved = !!before.reviewed;
      // The guard looked again and found the named control somewhere else.
      if (before.step) s = before.step;
      const hover = !!resolveStep && a === "move" && s.namedHover === true;
      if (hover) before = await guard.bindHover(s);
      if (!a.includes("click")) claim();
      const verify = async () => {
        if (localOnly) return;
        if (token !== epoch) throw Error("Cancelled");
        const feedback = await guard.after(
          s,
          index < steps.length - 1 || !!planProgress?.running,
        );
        if (feedback) result = [result, feedback].filter(Boolean).join(" ");
      };
      if (tabAction) {
        const ensure = async () => {
          signal.throwIfAborted();
          const point = await check();
          if (
            browserName(frontApp()?.id) !== browser ||
            (tabWindow && driver.active() !== tabWindow)
          )
            throw Error("Browser focus changed. Stopped.");
          if (driver.pressing?.()) throw Error("Paused · You took control");
          return point;
        };
        const access = mac ? platformAccess() : null;
        const tabHome = last;
        try {
          // The floating bar can cover + or a tab's close control before
          // the first hit test, long before move() gets a point to check.
          if (visibility.park()) await delay(40);
          const context = {
            reader: tabReader || {
              read: (probe, header) =>
                access.run("tabs", { probe, header, signal }),
            },
            check: ensure,
            windowClosed: () => tabWindow && !driver.isWindow(tabWindow),
            // The browser's own key for the tab in front, pressed once.
            ...(process.platform === "win32" && {
              shortcut: async () => {
                await ensure();
                const title = driver.activeTitle();
                inputSent = true;
                await pressChord("ctrl+w", tabWindow);
                for (let i = 0; i < 25; i++) {
                  await delay(100);
                  signal.throwIfAborted();
                  if (
                    !driver.isWindow(tabWindow) ||
                    (driver.active() === tabWindow &&
                      driver.activeTitle() !== title)
                  )
                    return "Closed 1 tab";
                }
                throw Object.assign(
                  Error(
                    "The tab still looks open. The browser may be asking about unsaved work.",
                  ),
                  { clicked: true },
                );
              },
            }),
            progress: (n, total) => {
              if (n > 1) live?.typingPause?.(1000);
              status("Closing tab " + n + " / " + total);
            },
            move: async ([x, y]) => {
              const end = mac ? { x, y } : screen.screenToDipPoint({ x, y });
              if (visibility.park(end)) await delay(35);
              await moveTabPointer(last, end, ensure, (p) => {
                last = p;
                driver.move(mac ? p : screen.dipToScreenPoint(p));
              });
            },
            click: async ([x, y]) => {
              const at = await ensure();
              if (!mac) {
                alignWindowsPointer(last, at, pointer, driver.move, mode);
                driver.move({ x, y });
              }
              inputSent = true;
              driver.click(last, "left", 1);
            },
          };
          if (a === "browser_reload") result = await clickReload(context);
          else if (a === "new_tab") {
            if (s.destination) {
              context.opened = async (view) => {
                let field;
                const bound = async () => {
                  await ensure();
                  if (!mac && (!field || driver.focusedControl() !== field))
                    throw Error(
                      "The address field changed. Navigation stopped.",
                    );
                };
                return navigateTab(view, s.destination, {
                  reader: context.reader,
                  check: ensure,
                  type: (url) =>
                    ownKeys(async () => {
                      if (!mac) field = driver.focusedControl();
                      for (let i = 0; i < url.length; i += 16) {
                        await bound();
                        driver.type(url.slice(i, i + 16));
                      }
                    }),
                  enter: () =>
                    ownKeys(async () => {
                      await bound();
                      driver.press("enter");
                    }),
                });
              };
            }
            // An empty tab is used up first. Only a plain "open a new tab"
            // always adds one.
            if (launched || !localOnly || s.destination) {
              if (launched) await delay(220);
              await ensure();
              const first = await context.reader.read();
              await ensure();
              const selected = first?.tabs?.filter((t) => t.selected);
              if (selected?.length === 1 && emptyTab(selected[0].name)) {
                if (!mac) await pressChord("ctrl+l");
                await ensure();
                if (!mac || launched)
                  return context.opened
                    ? await context.opened(first)
                    : "The empty tab that was open is ready to use";
              }
            }
            result = await openTab(context);
          } else result = await closeTabs(s, context);
        } finally {
          access?.close();
          if (config.smartMouse !== false && last !== tabHome) {
            home = tabHome;
            await putBack().catch(() => {});
          }
        }
        rememberAction(result);
        inspectNext();
        break;
      }
      if (windowAction) {
        result = await windowAction(
          check,
          process.platform === "win32"
            ? (point) => {
                last = screen.screenToDipPoint(point);
                driver.move(point);
              }
            : undefined,
        );
        rememberAction(`${result} (${s.text})`);
        if (index < steps.length - 1) await verify();
        if (guard.unverified) break;
        continue;
      }
      if (a === "save_screenshot") {
        taskFiles.current = null;
        if (visibility.park()) await delay(80);
        await check();
        const part = s.w != null;
        const image = await media(
          "crop",
          part ? s : { x: 0, y: 0, w: 1000, h: 1000 },
        );
        await check();
        let directory;
        if (s.text === "choose") {
          const picked = await dialog.showOpenDialog({
            title: "Where should Potato save the screenshot?",
            properties: ["openDirectory", "createDirectory"],
          });
          if (picked.canceled || !picked.filePaths[0])
            throw Error("Save cancelled.");
          directory = picked.filePaths[0];
          await check(true);
        }
        const file = await taskFiles.save(image, s.text, signal, directory);
        // A snap of one thing is ready to paste, and to change by asking.
        if (part) {
          await copyPicture(image).catch(() => {});
          lastPicture = { file: taskFiles.current.file, mime: "image/png" };
        }
        result =
          (part
            ? "That part of the screen was copied and saved in "
            : "Screenshot saved in ") +
          (directory ? "chosen folder" : s.text || "Pictures/Potato") +
          ": " +
          file;
        stepNote(result);
        if (directory) {
          inspectNext();
          break;
        }
        continue;
      }
      if (a === "select_file") {
        const file = await taskFiles.select(
          s.text,
          async () => {
            const picked = await dialog.showOpenDialog({
              title: "Choose a file for Potato",
              properties: ["openFile"],
            });
            return picked.canceled ? null : picked.filePaths[0];
          },
          signal,
        );
        result = "File selected: " + file;
        stepNote(result);
        inspectNext();
        break;
      }
      if (a === "gmail_compose") {
        await check();
        await shell.openExternal(gmailURL(s.text));
        result =
          "Gmail compose requested. Check the recipient and wait for Gmail to load.";
        await delay(850);
        await verify();
        inspectNext();
        break;
      }
      if (a === "attach_file") {
        const selected = taskFiles.current;
        const file = await taskFiles.verified(selected);
        if (process.platform !== "win32")
          throw Error("Choose the selected file in the browser upload dialog.");
        const attach = windowsChooser();
        // Hands-free attaches straight away. Other modes confirm first.
        if (reviewMode() !== "never") {
          const { response } = await dialog.showMessageBox({
            type: "question",
            title: "Potato",
            message: "Attach this file to the current browser page?",
            detail:
              file +
              "\n\nCheck the site and recipient before uploading. A website may receive the file immediately.",
            buttons: ["Cancel", "Attach file"],
            cancelId: 0,
            defaultId: 0,
            noLink: true,
          });
          if (response !== 1) throw Error("Action cancelled");
          await delay(150);
        }
        await check(true);
        await taskFiles.verified(selected);
        await attach(file, signal);
        result =
          "File picker submitted. Verify the file name and wait for upload completion before sending.";
        await verify();
        inspectNext();
        break;
      }
      if (before.pressed) {
        inputSent = true;
        await delay(55);
        await verify();
        if (guard.unverified) break;
        continue;
      }
      if (["label", "box", "line"].includes(a)) {
        mark(s);
        continue;
      }
      if (a === "copy_region") {
        const data = await media("crop", s);
        await check();
        await copyPicture(data);
        result = localOnly ? tr("Screenshot copied") : "Screenshot copied";
        continue;
      }
      if (a === "record" && process.platform === "win32") {
        await recorder.start({
          seconds: s.seconds,
          microphone: config.micDevice,
        });
        if (token !== epoch) return;
        result = s.seconds
          ? "Recording the screen with sound for " +
            s.seconds +
            " seconds. It stops by itself."
          : "Recording the screen with sound. It goes on until you say “stop recording” or press Stop at the top right.";
        rememberAction("Started a screen recording");
        continue;
      }
      if (a === "record") {
        ui("record", s.seconds);
        const data = await media("record", s.seconds);
        if (token !== epoch) return;
        const file = path.join(
          app.getPath("videos"),
          "Potato-" + Date.now() + ".webm",
        );
        await fs.promises.writeFile(file, Buffer.from(data));
        result = localOnly
          ? tr(mac ? "Saved to Movies" : "Saved to Videos")
          : "Saved " + path.basename(file);
        continue;
      }
      // A command in the Console of the browser in front, once.
      if (a === "console") {
        if (process.platform !== "win32")
          throw Error("The Console can't be used here.");
        const ran = await visit({
          name: "Console",
          tools: { panel: "console", code: s.text },
        });
        result = [result, ran].filter(Boolean).join(" ");
        inspectNext();
        break;
      }
      if (a === "open") {
        if (
          process.platform === "win32" &&
          s.text === "chrome" &&
          !s.profile &&
          !resolveStep &&
          !planProgress?.running
        ) {
          const { profile, question } = await chromeProfile();
          if (token !== epoch) throw Error("Cancelled");
          if (question)
            return localOnly
              ? question
              : question +
                  "\nNothing was opened yet. Ask the user exactly this in their language, with every number and name. When they answer, send open with chrome profile and its number, then carry on with the rest of their request.";
          if (profile) s = { ...s, profile };
        }
        // Already open: switch to it instead of opening a second copy. On a
        // Mac, opening an app that runs already does this by itself.
        const earlier = s.profile && driver.active?.();
        const open =
          process.platform === "win32" &&
          !s.profile &&
          !folders.includes(s.text)
            ? await desktop().findApp(s.text)
            : null;
        if (token !== epoch) throw Error("Cancelled");
        const switched = open && (await desktop().focus(open));
        if (token !== epoch) throw Error("Cancelled");
        if (open && !switched)
          throw Error(
            "The app is already open but could not be brought to the front.",
          );
        if (switched) {
          rememberLaunch(s.text);
          layouts.opened(s.text);
          memory.opened(s.text);
          rememberAction(`Switched to ${s.text}, which was already open`);
          if (!localOnly)
            result = [
              result,
              `${s.text} was already open, so Potato switched to it instead of opening another.`,
            ]
              .filter(Boolean)
              .join(" ");
          await delay(150);
          // The foreground handle was verified. Further clicks need a
          // fresh image, even when switching to the already-active window.
          if (!localOnly && !resolveStep) {
            inspectNext();
            break;
          }
          await verify();
          if (guard.unverified) break;
          continue;
        }
        const before = frontApp();
        // An app that isn't on this computer opens as its website instead.
        const website = websiteFor(s.text);
        let page =
          website &&
          (website.page ||
            (process.platform === "win32"
              ? !isWindowsApp(s.text) && missingApp(s.text)
              : !Object.hasOwn(programs, s.text)));
        if (!page)
          try {
            await openProgram(s.text, s.profile);
            if (s.profile) profileChoice.choose(s.profile);
          } catch (error) {
            if (!website || !/was not found/.test(error.message)) throw error;
            page = true;
          }
        if (page) {
          if (token !== epoch) throw Error("Cancelled");
          result = [result, await visit(website)].filter(Boolean).join(" ");
          if (!localOnly) await delay(500);
          if (!localOnly && !resolveStep) {
            inspectNext();
            break;
          }
          await verify();
          if (guard.unverified) break;
          continue;
        }
        // Chrome may already be in front with another profile.
        for (let i = 0; s.profile && i < 40; i++) {
          const now = driver.active?.();
          if (now && now !== earlier) break;
          await delay(100);
          if (token !== epoch) throw Error("Cancelled");
        }
        // Say so when another app came to the front instead of this one.
        const opened = await checkOpened(s.text, {
          front: frontApp,
          before,
          self: ownNames(),
          timeout:
            s.text === "androidstudio"
              ? 18000
              : s.text === "vscode"
                ? 10000
                : isWindowsApp(s.text)
                  ? 6000
                  : 2500,
          signal,
        });
        if (token !== epoch) throw Error("Cancelled");
        if (
          !opened &&
          process.platform === "win32" &&
          isWindowsApp(s.text) &&
          knownWindow(s.text)
        ) {
          return (
            "Could not verify that " +
            s.text +
            " is in front. Is the requested window visible?"
          );
        }
        if (opened?.ok === false) {
          const values = { name: s.text, found: opened.found };
          const note = localOnly
            ? tr("{found} opened instead of {name}", values)
            : "Another application is in front. Inspect the new screen before continuing. Leave unrelated windows alone.";
          result = [result, note].filter(Boolean).join(" ");
        }
        if (opened?.ok) {
          rememberLaunch(s.text);
          layouts.opened(s.text);
          memory.opened(s.text);
        } else if (!opened && planProgress?.running) {
          throw Error("Could not verify the foreground app.");
        }
        rememberAction(
          opened?.ok === false
            ? `Tried to open ${s.text}, but ${opened.found} came to the front`
            : `Opened ${s.text}`,
        );
        if (!localOnly) await delay(s.text === "vscode" ? 500 : 220);
        if (!localOnly && !resolveStep) {
          inspectNext();
          break;
        }
        await verify();
        if (opened?.ok === false) {
          inspectNext();
          break;
        }
        if (guard.unverified) break;
        continue;
      }
      if (a === "focus") {
        const win = await desktop().findWindow(s.text);
        if (token !== epoch) throw Error("Cancelled");
        if (!win)
          throw Error(
            "No unique matching window. Use a more specific window title.",
          );
        if (!(await desktop().focus(win)))
          throw Error(
            "The window did not come to the front. Click inside it if it is visible, never its taskbar button.",
          );
        rememberAction(
          `Switched to ${win.name}${win.title && win.title !== win.name ? ": " + win.title : ""}`,
        );
        await delay(150);
        if (!localOnly && !resolveStep) {
          inspectNext();
          break;
        }
        await verify();
        if (guard.unverified) break;
        continue;
      }
      if (a === "wait") {
        await delay(400);
        continue;
      }
      if (mac && !systemPreferences.isTrustedAccessibilityClient(false))
        throw Error("Allow Accessibility in Settings to control apps.");
      if (s.x != null && (a === "move" || pointerInput)) {
        const aimPoint = (s) => ({
          x:
            bounds.x +
            Math.min(bounds.width - 1, Math.round((s.x * bounds.width) / 1000)),
          y:
            bounds.y +
            Math.min(
              bounds.height - 1,
              Math.round((s.y * bounds.height) / 1000),
            ),
        });
        const p = aimPoint(s);
        const start = last;
        const windows = process.platform === "win32";
        const smart =
          (windows || mac) &&
          config.smartMouse !== false &&
          a.includes("click") &&
          (p.x !== start.x || p.y !== start.y);
        if ((windows || mac) && driver.pressing?.())
          throw Error("Paused · You took control");
        if (
          (windows || mac) &&
          (hover ||
            (config.smartMouse !== false &&
              resolveStep &&
              !retargeted &&
              before.target &&
              a.includes("click") &&
              !localOnly))
        ) {
          // Only glide to a verified control. Re-evaluate the same identity
          // after each move, even if a tooltip or layout shift covered it.
          const locked = guard.observation?.window;
          const ensure = async () => {
            signal.throwIfAborted();
            const current = await check();
            if (
              driver.pressing?.() ||
              (locked && guard.activeWindow() !== locked)
            )
              throw Error("Paused · You took control");
            return current;
          };
          if (!hover) home = start;
          const updated = await track(guard, before, s, {
            check: ensure,
            point: () => (windows ? screen.dipToScreenPoint(last) : undefined),
            travel: async (step) => {
              const end = aimPoint(step);
              if (visibility.park(end)) await delay(35);
              await glide(last, end, {
                slow: !!config.slow,
                check: ensure,
                move: async (point) => {
                  last = point;
                  await driver.move(
                    mac ? point : screen.dipToScreenPoint(point),
                  );
                },
              });
              const at = await ensure();
              if (windows)
                alignWindowsPointer(last, at, pointer, driver.move, mode);
            },
          });
          s = updated.step;
          before = updated.before;
          if (hover) {
            await guard.recheck(
              before,
              s,
              windows ? screen.dipToScreenPoint(last) : undefined,
            );
            const at = await ensure();
            if (nudged(at, last)) throw Error("Paused · You took control");
            if (realign)
              alignWindowsPointer(last, at, pointer, driver.move, mode);
            if (!planProgress?.running && token === epoch)
              choice.remember(before.target, at);
          }
        } else if (smart) {
          // Animate only the overlay. The physical pointer stays with the user
          // until the verified click and skips intermediate hover targets.
          if (overlay && !overlay.isDestroyed() && !overlay.isVisible()) {
            const path = humanPath(start, p, {
              slow: !!config.slow,
              bounds,
            }).map((point) => ({
              x: point.x - bounds.x,
              y: point.y - bounds.y,
              t: point.t,
            }));
            const duration = config.slow
              ? 440
              : Math.round(
                  Math.min(
                    230,
                    90 + Math.hypot(p.x - start.x, p.y - start.y) * 0.16,
                  ),
                );
            mark({ action: "pointer", path, duration, size: cursorSize() });
            try {
              await delay(duration);
            } finally {
              if (token === epoch) clearOverlay();
            }
            await delay(25);
          }
          const current = await check();
          if (driver.pressing?.() || nudged(current, start))
            throw Error("Paused · You took control");
          home = current;
          last = p;
          await driver.move(mac ? p : screen.dipToScreenPoint(p));
        } else {
          // On Windows the pointer travels like a hand: curved, eased, timed by
          // distance, with a small corrected overshoot on long moves.
          const frames = config.slow ? 16 : 1;
          const route = windows
            ? humanPath(start, p, { slow: !!config.slow, bounds })
            : Array.from({ length: frames }, (_, i) => ({
                x: Math.round(start.x + ((p.x - start.x) * (i + 1)) / frames),
                y: Math.round(start.y + ((p.y - start.y) * (i + 1)) / frames),
                t: i * 12,
              }));
          const started = performance.now();
          for (const [i, point] of route.entries()) {
            const wait = started + point.t - performance.now();
            if (wait > 0) await delay(wait);
            // Timers run late. Skip points that are already in the past, so
            // the pointer keeps an even pace instead of stopping and jumping.
            const late = performance.now() - started;
            if (route[i + 1] && route[i + 1].t <= late) continue;
            await check();
            last = { x: point.x, y: point.y };
            await driver.move(
              mac || compositor ? last : screen.dipToScreenPoint(last),
            );
          }
        }
        if (a.includes("click") && !before.target)
          await delay(smart ? 25 : windows ? settleBeforeClick() : 15);
        if (
          a.includes("click") ||
          (a === "scroll" && process.platform === "win32")
        )
          observed = await check();
      }
      if (scopedWheel && s.x == null) {
        // Windows routes wheel events to the window under the pointer.
        // Keep a user's chosen pane, but never scroll a background app.
        const point = wheelPoint(observed);
        const header = browserName(frontApp()?.id)
          ? Math.round(
              132 * (screen.getDisplayNearestPoint(observed).scaleFactor || 1),
            )
          : 0;
        const target = driver.scrollPoint(wheelWindow, point, header);
        if (!target) throw new Changed("Could not confirm the scroll window.");
        if (target.x !== point.x || target.y !== point.y) {
          if (driver.pressing?.()) throw Error("Paused · You took control");
          home = observed;
          // Move to a representable logical pixel. On scaled monitors a
          // physical midpoint can otherwise read back one pixel away.
          last = screen.screenToDipPoint(target);
          const aligned = screen.dipToScreenPoint(last);
          if (
            driver.active() !== wheelWindow ||
            driver.pointerWindow(aligned) !== wheelWindow
          )
            throw new Changed("Could not confirm the scroll window.");
          wheelOrigin = point;
          wheelTarget = aligned;
          await driver.move(aligned);
          // Allow Windows to deliver WM_MOUSEMOVE before the wheel tick.
          await delay(45);
          observed = await check();
          // Electron rounds logical points differently across displays.
          // Only adopt that rounding if Win32 confirms the exact pixel.
          if (realign && wheelMoved(wheelPoint(observed))) {
            await driver.move(aligned);
            observed = await check();
          }
          if (wheelMoved(wheelPoint(observed)))
            throw Error("Paused · You took control");
          last = observed;
        }
      }
      if (pointerInput) {
        if (visibility.park(last)) {
          await delay(35);
          observed = await check();
        }
        if (home && (driver.pressing?.() || nudged(observed, last)))
          throw Error("Paused · You took control");
        if (process.platform === "win32")
          alignWindowsPointer(last, observed, pointer, driver.move, mode);
      }
      if (a === "drag") {
        const window = driver.active();
        if (
          guard.observation?.window &&
          guard.activeWindow() !== guard.observation.window
        )
          throw new Changed();
        const end = {
          x:
            bounds.x +
            Math.min(
              bounds.width - 1,
              Math.round((s.to_x * bounds.width) / 1000),
            ),
          y:
            bounds.y +
            Math.min(
              bounds.height - 1,
              Math.round((s.to_y * bounds.height) / 1000),
            ),
        };
        if (visibility.park(end)) await delay(35);
        const from = screen.dipToScreenPoint(last),
          to = screen.dipToScreenPoint(end);
        // Dropping something on another app could send or move it.
        if (
          !window ||
          driver.pointerWindow(from) !== window ||
          driver.pointerWindow(to) !== window
        )
          throw Object.assign(Error("Paused · Drag inside one window."), {
            recover:
              "Nothing was dragged: both ends must be inside the window in front. Look at the new screenshot and choose both points there.",
          });
        inputSent = true;
        const dragged = await dragToEdge({
          from,
          to,
          steps: 28,
          check,
          move: (p) => {
            driver.move(p);
            last = pointer.getCursorScreenPoint();
          },
          button: driver.button,
          canStart: () => !driver.pressing(),
          stillActive: () => driver.active() === window,
        });
        if (!dragged) throw Error("Paused · You took control");
        await delay(120);
        await verify();
        if (guard.unverified) break;
        continue;
      }
      if (a.includes("click")) {
        if (!localOnly || before.frame) {
          const clickPoint =
            process.platform === "win32"
              ? screen.dipToScreenPoint(last)
              : undefined;
          await guard.recheck(before, s, clickPoint);
          const current = await check();
          if (home && nudged(current, last))
            throw Error("Paused · You took control");
          if (process.platform === "win32")
            alignWindowsPointer(last, current, pointer, driver.move, mode);
        }
        if (driver.pressing?.()) throw Error("Paused · You took control");
        claim(before.target?.control);
        inputSent = true;
        await driver.click(
          last,
          a === "right_click" ? "right" : "left",
          a === "double_click" ? 2 : 1,
        );
        const clicked = last;
        if (home) {
          await delay(35);
          await putBack();
          if (token !== epoch) throw Error("Cancelled");
        }
        if (
          (process.platform === "win32" || mac) &&
          overlay &&
          !overlay.isDestroyed()
        ) {
          const alreadyVisible = overlay.isVisible();
          const pulse = {
            action: "pulse",
            size: cursorSize(),
            x: clicked.x - bounds.x,
            y: clicked.y - bounds.y,
          };
          if (alreadyVisible) overlay.webContents.send("mark", pulse);
          else mark(pulse);
          await delay(240);
          if (token !== epoch) throw Error("Cancelled");
          if (!alreadyVisible) clearOverlay();
          await delay(35);
        }
      }
      if (a === "scroll") {
        const wheel =
          process.platform === "win32" ? wheelPath(s.dy) : [{ dy: s.dy }];
        for (const tick of wheel) {
          if (tick.delay) await delay(tick.delay);
          let point = await check();
          if (realign && wheelTarget && wheelMoved(wheelPoint(point))) {
            await driver.move(wheelTarget);
            point = await check();
          }
          const physical = scopedWheel && wheelPoint(point);
          if (
            scopedWheel &&
            (!wheelWindow ||
              driver.active() !== wheelWindow ||
              wheelMoved(physical) ||
              driver.pointerWindow(physical) !== wheelWindow ||
              driver.pressing?.())
          )
            throw new Changed("Could not confirm the scroll window.");
          await driver.scroll(tick.dy);
        }
        if (home) {
          // Keep the pointer over the intended pane until the browser has
          // dispatched the wheel event. Never repeat an unverified scroll.
          await delay(80);
          await putBack();
        }
      }
      if (a === "press") {
        await checkKeys();
        // Otherwise Potato would take its own stop key before it reaches the
        // active app.
        await stopper.lend(s.text, () =>
          ownKeys(() => driver.press(s.text, signal)),
        );
      }
      if (a === "type" && driver.gnome && !(await driver.typable(s.text)))
        // Terminals paste from the selection, other apps from the clipboard.
        await paste(s.text, {
          places: [clipboard, clipboard.selection],
          ClipboardItem,
          signal,
          beforeSend: async () => {
            await delay(60);
            await checkKeys();
          },
          send: async () => {
            await driver.paste();
            await delay(250);
          },
        });
      else if (
        a === "type" &&
        process.platform === "win32" &&
        pastesCode(s.text, frontApp(), browserName(frontApp()?.id))
      )
        await paste(s.text, {
          places: [clipboard],
          ClipboardItem,
          signal,
          beforeSend: checkKeys,
          send: async () => {
            // Reading the clipboard takes a moment. Look at the target again.
            await checkKeys();
            await ownKeys(() => driver.press("primary+v", signal));
            // A busy app reads the clipboard late. Putting the old contents
            // back too soon would paste those instead.
            await delay(1500);
          },
        });
      else if (a === "type" && process.platform === "win32")
        await ownKeys(() =>
          typeWindowsText(
            s.text,
            driver,
            checkKeys,
            (ms) => {
              if (!localOnly && token === epoch) live?.typingPause?.(ms);
              return delay(ms);
            },
            target,
          ),
        );
      else if (a === "type") {
        for (const chunk of linux && !driver.gnome
          ? [s.text]
          : s.text.match(/.{1,60}/gsu)) {
          await checkKeys();
          await ownKeys(() => driver.type(chunk, signal));
          await delay(12);
        }
      }
      if (a === "type") guard.wrote(s.text);
      // The click pulse already waited for a paint. For a named control,
      // after() also polls for the requested state. Avoid a second fixed
      // wait before starting those checks.
      if (
        !localOnly &&
        !(resolveStep && inputSent && before.target && a.includes("click"))
      )
        await delay(config.slow ? 250 : 55);
      await verify();
      changedStreak = 0;
      askNext = false;
      if (guard.unverified) break;
    } catch (error) {
      if (claimed && attempts.grave && token === epoch && !signal.aborted)
        attempts.unknown = true;
      if (home && !stoppedByPerson(error)) await putBack().catch(() => {});
      if (
        inputSent &&
        s.action.includes("click") &&
        !localOnly &&
        (!resolveStep || planProgress?.running) &&
        !stoppedByPerson(error) &&
        token === epoch &&
        !signal.aborted
      ) {
        // A failed visual verification cannot tell us whether the native
        // click succeeded. Block this attempt from being replayed.
        guard.uncertainClick();
        return "The click may have been sent but its result could not be confirmed. Do not repeat it. Inspect the new screenshot before continuing.";
      }
      if (s?.action === "close_tab") {
        const again = !error.clicked && attempts.release();
        // Which check failed, never a tab's name.
        console.log("The tab was not closed:", error.message);
        if (localOnly || stoppedByPerson(error) || reviewMode() !== "never")
          throw error;
        return (
          "The close_tab step did not work: " +
          error.message +
          " Look at the new screenshot only. " +
          (!again
            ? "Never close it again or answer a dialog. Say what you see."
            : "Nothing was closed. If the tab is still there, bring the browser to the front and use close_tab once more.")
        );
      }
      if (
        error?.changed &&
        !error.moving &&
        !approved &&
        !error.reviewed &&
        !inputSent &&
        reviewMode() === "never" &&
        token === epoch &&
        !signal.aborted &&
        s?.action.includes("click") &&
        retriedIndex !== index
      ) {
        retriedIndex = index;
        stepNote("Finding the control again");
        retryClick = await guard.refind(s, check);
        if (retryClick) {
          index--;
          continue;
        }
      }
      // A saved sequence has no model to read recovery instructions.
      // It must not report completion if this step could not be verified.
      if (resolveStep && reviewMode() === "never") {
        if (error?.changed)
          throw Error("Could not verify the workflow target.");
        throw error;
      }
      if (localOnly && error?.changed && reviewMode() === "never")
        return movedTargetNote;
      const next = await recoverChange(error, step, {
        localOnly,
        token,
        asked: askNext,
        approved: approved || error?.reviewed === true,
        remaining: index < steps.length - 1,
      });
      if (next === "ask") {
        askNext = true;
        index--;
        continue;
      }
      if (typeof next !== "string") throw error;
      result = [result, next].filter(Boolean).join(" ");
      break;
    }
  }
  return result;
}
// The person pressed Stop or its key, cancelled a picker, or moved the mouse or
// typed. That always ends the task, even hands-free.
function stoppedByPerson(error) {
  return (
    error?.name === "AbortError" ||
    /^(?:Cancelled|Action cancelled|Save cancelled|File selection cancelled|Paused · You took control)/.test(
      String(error?.message ?? ""),
    )
  );
}
const fixItYourself =
  " Look at the new screenshot. Check the target, wait for loading if needed and fix it another way using a visible control. Do not ask the user to approve a routine retry. If the target is ambiguous or progress is still blocked, ask one specific question. Never repeat an action whose outcome is uncertain.";
const askWhatNext =
  " Look at the new screenshot, but send no more actions for now. In one short sentence, in the user's language, say what did not work and ask what they want to do. Never read out this message.";
// Hands-free, a request the desktop couldn't carry out (an unknown app, a bad
// step) goes back to the model to correct. In any other spoken conversation the
// model says what failed and asks. Stopping it, or a problem with its own way
// back, such as a permission, still ends the task.
function afterFailure(error) {
  const handsFree = reviewMode() === "never";
  const message = String(error?.message || "Unknown error");
  if (
    (!handsFree && (!voice || troubleKind(message, provider()) !== "other")) ||
    guard.signal.aborted ||
    stoppedByPerson(error) ||
    /^Paused · Another action/.test(message)
  )
    return null;
  stepNote(
    handsFree ? "Something went wrong · fixing it" : "That step didn’t work",
  );
  return (
    "That request did not work: " +
    message.replace(/^Paused · /, "").slice(0, 400) +
    "." +
    (handsFree ? fixItYourself : askWhatNext)
  );
}
// Hands-free: a step that failed goes back to the model with the reason, so
// it can correct itself instead of the person getting a pause to click.
function failedStep(step, error) {
  const why = String(error?.message || "Unknown error")
    .replace(/^Paused · /, "")
    .slice(0, 200);
  return (
    "The " + step.action + " step did not work: " + why + "." + fixItYourself
  );
}
// The screen moved on between the model's look and the input. Nothing was
// sent, so don't stop the person with a pause. Tell the model what happened;
// it gets a fresh screenshot with the result and looks again. If that keeps
// happening, show the person the current screen and ask once.
let changedStreak = 0;
async function recoverChange(
  error,
  step,
  { localOnly, token, asked, approved, remaining },
) {
  if (localOnly || token !== epoch || guard.signal.aborted) return null;
  const handsFree = reviewMode() === "never";
  const skipped = remaining ? " Remaining actions were skipped." : "";
  // Hands-free, or asked only about what matters: nothing was sent, so the
  // model looks again and tries another way. Nobody is asked to click anything.
  if (
    (handsFree || reviewMode() === "matters") &&
    typeof error?.recover === "string"
  ) {
    stepNote("Looking at the screen again");
    return error.recover + skipped;
  }
  if (!error?.changed) {
    if (!handsFree || stoppedByPerson(error)) return null;
    stepNote("Something went wrong · fixing it");
    return failedStep(step, error) + skipped;
  }
  // Someone who reviews every action, or who approved this one, hears about
  // a change. The retried step shown after an out-of-date look is the
  // exception: it reports back instead of stopping a second time.
  if (reviewMode() === "all" || (approved && !asked)) return null;
  // Only the kind of step and the check that refused it. Never a label, a text
  // or a place on the screen.
  console.log(
    "Nothing sent, the screen changed:",
    step.action,
    /Guard\.(\w+)/.exec(error.stack || "")?.[1] || "input",
  );
  changedStreak++;
  const click = step.action.includes("click") && step.x != null;
  if (!handsFree && click && !asked && changedStreak >= 2) {
    const frame = await media("frame").catch(() => null);
    if (frame && token === epoch && !guard.signal.aborted) {
      await guard.observe(frame);
      stepNote("Screen changed · asking with a fresh picture");
      return "ask";
    }
  }
  stepNote("Screen changed · looking again");
  const what =
    step.action === "type"
      ? "The active window changed while typing, so typing stopped. Some of the text may already be there."
      : step.action === "press"
        ? "The active window changed, so the key was not sent."
        : missedClick;
  return (
    what +
    // A banner that turns by itself never holds still long enough.
    (click && (error.moving || changedStreak >= 2)
      ? " That part of the page keeps moving, such as a banner that changes by itself. Never wait for it to come round again. Use what stays still: the search bar, a section in the menu such as Sports, the small pictures beside the banner's button, which show that slide at once when clicked, or a list further down."
      : "") +
    (click
      ? " Locate the intended control again in the new screenshot. Use its current label and center. Never guess or reuse stale coordinates. Continue the task only once it is clearly identified."
      : " Look at the new screenshot and continue only if it is still needed.") +
    skipped
  );
}
const handsFree =
  "Hands-free mode. Carry out the user's requested steps without routine approval questions or narration. If a step fails, inspect the new screenshot and try a different visible control when safe. Never guess another app, site, file or window. If the goal is ambiguous, a required detail is missing or you remain blocked, ask one short question that will let you continue, with the choices that are available. Stop at once when the user says stop, presses Esc or takes over the mouse or keyboard.";
// Hinglish is shown in Latin letters, even when speech comes back in Devanagari.
const latin = (text) =>
  languageCode(config.language) === "hi-Latn" ? romanize(text) : text;
// The model ChatGPT picked when nobody chose one.
let chosen = "";
function configured() {
  return Boolean(config.provider || availableKey(config, providerEnv));
}
function connect(voiceSession = false) {
  if (waylandOnly) throw Error(tr(localOnlyMessage));
  if (!configured())
    throw Error(
      tr(
        "Choose a connection in Settings and save before sharing your screen.",
      ),
    );
  clearTimeout(idleTimer);
  // A prewarmed text thread cannot accept audio just because the mic was clicked.
  if (
    live &&
    voiceSession &&
    provider() === "chatgpt" &&
    !config.localVoice &&
    !live.hasAudio
  ) {
    live.close();
    live = null;
  }
  if (live) return live;
  const mode = provider();
  const key = apiKey();
  if (slots[mode] && mode !== "custom" && !key)
    throw Error("Check your " + serviceName(mode) + " API key.");
  const Client = {
    chatgpt: Subscription,
    openai: OpenAI,
    google: Google,
    api: Live,
    gemini: Gemini,
    routerlive: Gemini,
    here: LocalVision,
    ollama: LocalVision,
    studio: LocalVision,
    minicpm: MiniCPM,
    openrouter: config.routerAudio ? OpenRouter : OpenRouterText,
    trustedrouter: TrustedRouter,
    aimlapi: AIMLAPI,
    vercel: Vercel,
    deepseek: DeepSeek,
    custom: CustomGateway,
  }[mode];
  let settled;
  function prepare() {
    if (process.platform === "win32") refreshApplications();
    if (tabReader && browserName(frontApp()?.id)) tabReader.prepare();
    if (videoTab()) videoPlayer.prepare();
    if (inExplorer()) explorer.prepare();
    if (!reviewing() && visibility.park()) {
      presence?.setToolTip(voice ? listeningTip() : tr("Potato · Working"));
      settled = delay(55);
    }
  }
  return (live = new Client(key, {
    prepare,
    voiceSession,
    catalog: mode === "chatgpt" ? rememberModels : undefined,
    tr: trace,
    provider: mode,
    model: modelSettings(config, providerEnv)[mode],
    ...(mode === "custom" ? { baseUrl: config.customBaseUrl } : {}),
    ...(mode === "here" ? { server: () => onDevice.start() } : {}),
    speed: config.speed,
    selected: (model) => {
      chosen = model;
      refreshSettings();
    },
    audioEnabled: !!config.routerAudio,
    localVoice: mode === "chatgpt" && !!config.localVoice,
    language: languageCode(config.language),
    outputVoice: chosenVoice(config.outputVoice),
    preferences: [
      languageInstructions(config.language),
      !linux &&
        Client === Gemini &&
        "For short spoken requests to open a new tab, scroll, control a video, hover on a named button, minimize windows, arrange apps or websites, swap sides or undo a layout, call desktop once with a wait step. Potato resolves supported commands locally from the final transcript. A hover only moves the pointer. Never turn it into a click. For multi-step work check one result before acting on the next. Do not announce success before the desktop result. If the result is uncertain, say so and never repeat an uncertain click.",
      !linux &&
        "To make YouTube or a video louder or quieter, focus its player and press up or down, 5% each. Never change the computer’s own volume or open its speaker icon unless the user names the computer.",
      !linux &&
        "To open an app or a well-known website, use the open action with its name. Do not look for its icon. Click the visible button, link, tab or menu that does what is asked. Use a keyboard shortcut only when the user asks for one, when nothing visible does it, or when clicking failed. Enter, tab, escape and the arrows are fine for forms and lists.",
      reviewMode() === "never" && handsFree,
      config.preferences,
    ]
      .filter(Boolean)
      .join("\n"),
    cancel,
    shortcuts,
    desktopRequest: spokenDesktop,
    performDesktop,
    prepareTabs: () => tabReader?.prepare(),
    activeTarget:
      process.platform === "win32"
        ? (name) => {
            if (name === "active") return driver.active();
            if (!knownWindow(name)) return undefined;
            return matchesApp(name, frontApp("win32", !!storeId(name)))
              ? driver.active()
              : null;
          }
        : undefined,
    workflow: (text) => {
      request = text;
      memoryInput = text;
      acted = false;
      if (isWorkflow(text)) return runWorkflow(text, true);
      const task = desktopRequest(text);
      if (task) return performDesktop(task);
    },
    // Window titles and recent actions require their own permission.
    observe: async (frame, share = true) => {
      const names = share && sharesControls(config, provider());
      const includeDesktop =
        frame &&
        share &&
        config.shareDesktop === true &&
        provider() !== "minicpm";
      const [windows, controls] = await Promise.all([
        includeDesktop ? desktop().describe() : "",
        guard.observe(frame, names),
      ]);
      const desktopToo = includeDesktop && config.shareDesktop;
      // A question about an earlier chat brings the chats it is about.
      const past =
        share && provider() !== "minicpm"
          ? memory.describe(memoryInput, desktopToo)
          : "";
      if (!desktopToo)
        return past ? [controls, past].filter(Boolean).join("\n") : controls;
      return [journal.describe(), windows, controls, past]
        .filter(Boolean)
        .join("\n");
    },
    point: (text) => guard.point(text, config.language),
    partial: (text) => ui("partial", latin(text)),
    heard: (text) => {
      if (!voice || reviewing()) return;
      memoryInput = text;
      const words = latin(text).slice(-160);
      ui("heard", words);
      hub?.notify("heard", words);
    },
    playAudio: (chunk) => {
      if (voice && config.liveReplies !== false && !reviewing())
        ui("voiceAudio", chunk);
    },
    stopAudio: () => ui("silence"),
    liveFeedback: () => voice && config.liveReplies !== false && !reviewing(),
    acknowledge: () => {
      if (voice && config.liveReplies !== false) hub?.acknowledge();
    },
    numbers: (text) => {
      const command = numberCommand(text, numbers.active, config.language);
      if (command !== undefined) return navigate(command);
      numbers.clear();
    },
    act: async (steps, localOnly) => {
      const token = epoch;
      try {
        validate(steps);
        // Looking into earlier chats touches nothing on the desktop.
        if (steps[0].action === "recall") return memory.recall(steps[0].text);
        if (steps[0].action === "create_image")
          return await drawPicture(steps[0]);
        if (steps[0].action === "files") return await workOnFiles(steps[0]);
        if (steps[0].action === "clips") return await studyClips(steps[0]);
        const real = steps.filter((s) => s.action !== "wait");
        const onFile = !localOnly && (await clickFile(real[0]));
        if (token !== epoch) throw Error("Cancelled");
        if (onFile)
          return (
            onFile +
            (real.length > 1
              ? " Remaining actions were skipped. Inspect the new screen and continue the requested task."
              : "")
          );
        modelBatches.add(steps);
        if (attempts.unknown)
          throw Error("Previous action unconfirmed. Do not repeat it.");
        attempts.grave = false;
        for (const step of steps) {
          if (semantic(step.target)) step.goal = true;
        }
        const playing =
          steps.some((s) => /click|press|type/.test(s.action)) &&
          (await videoState());
        if (token !== epoch) throw Error("Cancelled");
        let output = await act(
          steps,
          !!localOnly && !steps.some((s) => needsReview(s)),
        );
        if (token === epoch && (playing || videoTab()))
          output =
            (output || "Executed") +
            (await keepPlaying(
              playing || {},
              live?.turn?.asked || memoryInput || request,
            ).catch(() => ""));
        if (
          token === epoch &&
          // Only a send, a payment or a deletion ends the task when its result
          // is unclear. After anything else the model looks again and goes on.
          ((attempts.grave &&
            (guard.unverified || /could not be confirmed/i.test(output))) ||
            /do not retry/i.test(output))
        )
          attempts.unknown = true;
        return output;
      } catch (error) {
        const report = token === epoch && afterFailure(error);
        if (!report) throw error;
        return report;
      }
    },
    // What the answer says wrongly about the video on the screen.
    checkClaim: (reply) =>
      aboutVideo(reply) && videoTab()
        ? videoState().then((state) => wrongAboutVideo(reply, state))
        : "",
    // The model looked at a fresh screen after an input nobody could confirm.
    settle: () => {
      if (attempts.unknown) return false;
      guard.unverified = guard.unverifiedClick = false;
      return true;
    },
    // After doing something, a few words are enough. An answer stays open.
    done: (message, outcome) =>
      message.startsWith("Paused · ")
        ? stop(message)
        : finish(
            latin(tr(message)),
            /^Stopped at |^Incomplete|^No visible|^No action taken|couldn't confirm|could not verify|unconfirmed/i.test(
              message,
            )
              ? "note"
              : outcome ||
                  (acted && message.length <= 48 && !/[\n?]/.test(message)
                    ? "done"
                    : "reply"),
          ),
    missed: () => finish(tr("Didn’t catch that. Try again?"), "missed"),
    preview: () => visibility?.restore(),
    error: stop,
    status: (text) => {
      busy = true;
      ui("busy", true);
      stopper.sync();
      progress(latin(text));
    },
    frame: async (background = false) => {
      const token = epoch;
      // Keep the sharing indicator and Stop button visible between commands.
      if (background !== true) prepare();
      await settled;
      if (token !== epoch || reviewing()) return "";
      const count = reviewCount();
      const frame =
        (background !== true && guard.takeFrame()) || (await media("frame"));
      return token === epoch && count === reviewCount() && !reviewing()
        ? frame
        : "";
    },
    arm,
  }));
}
ipcMain.handle("settings", (event) => {
  if (!ours(event)) throw Error("Unknown window.");
  return settings();
});
const links = {
  openai: "https://platform.openai.com/api-keys",
  google: "https://aistudio.google.com/apikey",
  openrouter: "https://openrouter.ai/settings/keys",
  vercel:
    "https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys&title=AI+Gateway+API+Keys",
  deepseek: "https://platform.deepseek.com/api_keys",
  trustedrouter: "https://trustedrouter.com/console/api-keys",
  aimlapi: "https://aimlapi.com/app/keys",
};
handle("getKey", (id) => {
  if (Object.hasOwn(links, id)) return shell.openExternal(links[id]);
});
ipcMain.on("resize", (event, width, height) => {
  if (
    !bar ||
    bar.isDestroyed() ||
    event.sender !== bar.webContents ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  )
    return;
  position({ width, height });
});
const inputIssues = {
  "mic-denied":
    "Allow microphone access for desktop apps in system privacy settings.",
  "mic-missing": "Reconnect your microphone or choose another input in Voice.",
  "mic-busy": "Close other apps using the microphone or choose another input.",
  "mic-timeout":
    "Microphone access timed out. Check the device and privacy settings.",
  "mic-unavailable": "Check your audio input and try the microphone test.",
  microphone:
    "The microphone stopped sending audio. Check your input and try again.",
};
ipcMain.on("stop", (event, reason) => {
  if (setup?.trial) return setup.failedTrial();
  if (
    event.sender === bar?.webContents &&
    typeof reason === "string" &&
    Object.hasOwn(inputIssues, reason)
  ) {
    stop();
    end("notice", {
      title: "Microphone unavailable",
      text: inputIssues[reason],
      left: { label: tr("Try again"), act: "listen" },
      right: { label: "Check input", act: "micInput" },
    });
    hub?.notify("error", inputIssues[reason]);
    return;
  }
  stop();
});
// The Mute button beside Stop. Potato keeps working on what it already heard.
ipcMain.on("mute", (event, on) => {
  if (!bar || bar.isDestroyed() || event.sender !== bar.webContents) return;
  if (voice && typeof on === "boolean") setMuted(on);
  // The click brought the island to the front. Give the app its place back.
  if (process.platform === "win32" && bar.isFocused()) bar.blur();
});
ipcMain.on("quit", (event) => {
  if (event.sender === bar?.webContents) app.quit();
});
// The island follows the pointer until the person lets go. The first message
// tells how far the pointer has already gone.
let dragTimer;
ipcMain.on("drag", (event, gone) => {
  if (!bar || bar.isDestroyed() || event.sender !== bar.webContents) return;
  arrive();
  clearInterval(dragTimer);
  if (!gone) {
    // Stay on the screen, and hang from the top again when left close to it.
    const at = bar.getBounds();
    const { workArea } = screen.getDisplayMatching(at);
    if (at.y - workArea.y < 14)
      bar.setBounds({ ...at, ...layout.size(), y: workArea.y });
    return position();
  }
  if (!Number.isFinite(gone.x) || !Number.isFinite(gone.y)) return;
  const from = screen.getCursorScreenPoint();
  const { x, y } = bar.getBounds();
  const follow = () => {
    if (bar.isDestroyed() || !bar.isVisible()) return clearInterval(dragTimer);
    const to = screen.getCursorScreenPoint();
    // Setting the size too keeps it from growing at fractional scales.
    bar.setBounds({
      ...layout.size(),
      x: Math.round(x + to.x - from.x + gone.x),
      y: Math.round(y + to.y - from.y + gone.y),
    });
  };
  follow();
  dragTimer = setInterval(follow, 12);
});
ipcMain.on("hide", (event) => {
  if (!ours(event)) return;
  stop();
  if (!bar.isDestroyed()) bar.hide();
});
// Only the bar's microphone speaks to the AI.
const { loudness } = require("./wave");
const { voices, chosen: chosenVoice } = require("./voices");
let lastMeter = 0;
ipcMain.on("audio", (event, bytes) => {
  if (!bar || bar.isDestroyed() || event.sender !== bar.webContents) return;
  if (setup?.trial) return setup.audio(bytes);
  if (!voice || bytes?.byteLength !== (live?.rate || 24000) / 25) return;
  if (awaitingMic) {
    awaitingMic = false;
    hub?.notify(
      "voice",
      live?.sessionModel
        ? "Listening with " + live.sessionModel
        : "Listening session started",
    );
    haptic();
  }
  if (muted) {
    // A second of silence lets the AI end a turn cut off mid-word. After
    // that nothing is sent until Potato is unmuted.
    if (!reviewing() && performance.now() - muted < 1000)
      live?.audio(new Uint8Array(bytes?.byteLength || 0));
    return;
  }
  // Only send a meter reading to the visible dashboard, never the samples.
  if (hub && performance.now() - lastMeter >= 80) {
    lastMeter = performance.now();
    if (
      !hub.window.isDestroyed() &&
      hub.window.isVisible() &&
      !hub.window.isMinimized()
    )
      hub.window.webContents.send("potato:level", loudness(bytes));
  }
  // While a question is open, nothing said reaches the AI.
  if (!reviewing()) island?.level(bytes);
  if (reviewing()) answer?.audio(bytes);
  else live?.audio(bytes);
});
ipcMain.handle("voice", async (event, automatic = false) => {
  if (event.sender !== bar?.webContents) return;
  // Trying the voice in setup uses the same microphone, and nothing else.
  if (setup?.trial) {
    if (mac) {
      const { trial } = setup;
      const allowed = await requestMicrophone(systemPreferences, null).then(
        () => true,
        () => false,
      );
      if (setup.trial !== trial) return;
      if (!allowed) return setup.failedTrial("microphone");
    }
    return { capture: false, rate: 16000, micDevice: config.micDevice };
  }
  const requested = epoch;
  try {
    return await startListening(requested, automatic === true);
  } catch (error) {
    if (requested === epoch) stop(error.message);
  }
});
async function startListening(requested, automatic) {
  dropChain();
  if (waylandOnly) throw Error(localOnlyMessage);
  if (config.voice === false) return;
  if (!configured()) {
    askToConnect(connectReply("none", { tr }));
    return;
  }
  if (!hearsDirectly() && !whisperLanguage(config.language))
    throw Error(
      "Potato can’t turn this language into text on this computer yet. Type instead, or choose another language.",
    );
  if (mac)
    await requestMicrophone(systemPreferences, null).catch((error) => {
      // Opening at login shouldn't greet anyone with a problem.
      if (automatic) return Promise.reject(Error("Cancelled"));
      throw error;
    });
  if (requested !== epoch) return;
  request = "";
  // Compile the read-only helper while voice is connecting. No tab or
  // window is inspected until the user actually requests a tab action.
  tabReader?.prepare();
  const client = connect(true);
  if (requested !== epoch) return;
  if (!client.speech?.recognize) numbers.clear();
  if (client.voiceReady) {
    busy = true;
    stopper.sync();
    ui("busy", true);
    status(
      hearsDirectly()
        ? tr("Connecting to {service}", { service: serviceName(provider()) })
        : tr("Starting voice…"),
    );
    try {
      await client.voiceReady();
    } catch (error) {
      if (requested !== epoch) return;
      if (!(error instanceof WhisperUnavailable)) throw error;
      stop();
      end("notice", {
        title: tr("Voice couldn’t start"),
        text: tr(error.text, { url: endpoint("whisper") }),
        left: { label: tr("Type instead"), act: "dismiss" },
        right: { label: tr("Try again"), act: "listen" },
      });
      return;
    }
    busy = false;
  }
  if (requested !== epoch) return;
  const target = previous;
  try {
    await release();
  } catch (e) {
    // Stop closes the GNOME session that release() was waiting for.
    if (requested === epoch) throw e;
  }
  if (requested !== epoch) return;
  // Windows can leave the bar focused after blur and SetForegroundWindow.
  // Yield once before listening; a later refocus must still interrupt the turn.
  if (
    process.platform === "win32" &&
    !bar.isDestroyed() &&
    bar.isVisible() &&
    bar.isFocused()
  ) {
    bar.hide();
    if (requested !== epoch || bar.isDestroyed()) return;
    bar.showInactive();
    const current = await waitForWindow(
      driver.active,
      target,
      () => {
        if (requested !== epoch || bar.isDestroyed()) throw Error("Cancelled");
      },
      delay,
    );
    if (requested !== epoch || bar.isDestroyed()) return;
    if (!target || bar.isFocused() || current !== target) {
      stop("Paused · Click the window you want to use, then try again.");
      return;
    }
  }
  voice = true;
  muted = 0;
  // Started from the bar on a Mac with a notch: the island takes over now
  // the bar has handed the keyboard back.
  if (islandReady()) stepAside();
  awaitingMic = true;
  ui("busy", false);
  presence?.setToolTip(listeningTip());
  stopper.sync();
  return {
    capture: !compositor,
    rate: client.rate || 24000,
    tempo: client.tempo || 1,
    micDevice: config.micDevice,
  };
}
// Prepare the local CLI during typing. No microphone, frames or prompt are sent.
ipcMain.on("warm", (event) => {
  if (
    !ours(event) ||
    waylandOnly ||
    !configured() ||
    provider() !== "chatgpt" ||
    live ||
    busy ||
    voice
  )
    return;
  try {
    const candidate = connect();
    const report = candidate.error;
    candidate.error = (message) => {
      if (busy || voice) report(message);
      else if (live === candidate) {
        live = null;
      }
    };
    idleTimer = setTimeout(() => {
      if (live === candidate) {
        candidate.close();
        live = null;
      }
    }, 90000);
  } catch {
    // Reported when they send the request.
  }
});
function runWorkflow(input, voice, failed) {
  shortcuts.reset();
  numbers.clear();
  return workflow(input, {
    directory: app.getPath("userData"),
    voice,
    guard,
    run: (steps, resolveStep) => {
      // The bar can retain focus on Windows when no other window is open.
      // Pure labels use the same validated path as a direct overlay command.
      // Even one non-label step requires takeover checks from the start.
      if (steps.every((step) => step.action === "label")) return act(steps);
      return runBatch(steps, false, resolveStep);
    },
  }).catch((error) => {
    failed?.();
    return error.message;
  });
}
// Only direct bar submissions can run these commands. Never fall through
// to model requests, numbered controls or the normal desktop driver.
async function waylandCommand(event, input) {
  if (!bar?.isFocused() || event.sender !== bar.webContents) return;
  const step = shortcuts.match(input, config.language);
  if (!["scroll", "copy_region", "open", "label"].includes(step?.action))
    return end("note", tr(localOnlyMessage));
  cancel();
  const token = epoch;
  busy = true;
  ui("busy", true);
  try {
    validate([step]);
    if (step.action === "open" || step.action === "label") {
      bar.hide();
      if (step.action === "open") await openProgram(step.text);
      else mark(step);
    } else {
      if (previous?.error) throw previous.error;
      if (!previous) throw Error("Focus a window before opening Potato.");
      await wayland.send(step, previous, guard.signal, () => {
        if (!bar.isFocused() || !previous)
          throw Error("Paused · The target changed. Ask again.");
        bar.hide();
      });
    }
    if (token !== epoch) return;
    shortcuts.completed(step);
    finish(tr(step.action === "copy_region" ? "Screenshot copied" : "Done"));
  } catch (e) {
    if (token === epoch) stop(e.message);
  }
}
async function waitInputRelease(token) {
  const origin = screen.getCursorScreenPoint();
  const window = driver.active?.();
  await driver.waitForEnterRelease({
    signal: guard.signal,
    interrupted: () =>
      token !== epoch ||
      bar?.isDestroyed() ||
      bar?.isFocused() ||
      !window ||
      driver.active?.() !== window ||
      movedDuringAction(pauseMode(), origin, screen.getCursorScreenPoint()),
  });
}
ipcMain.on("command", (event, input) => {
  if (event.sender !== bar?.webContents || typeof input !== "string") return;
  if (!input.trim()) return;
  if (waylandOnly) return waylandCommand(event, input);
  request = input;
  settleAfterBarClick();
  return submitBar(input).catch((err) => {
    console.error("Command failed", err?.name);
    stop("Command failed. Try again.");
  });
});
async function submitBar(input) {
  if (hub && (await hub.web(input))) return;
  return run(input);
}
// Buttons in the bar only name a step. They never carry a request or approve.
let confirmUpdate;
ipcMain.on("next", (event, act) => {
  if (event.sender !== bar?.webContents || typeof act !== "string") return;
  const answer = confirmUpdate;
  confirmUpdate = null;
  answer?.(act === "update");
  if (waylandOnly) return;
  if (act === "daily:later") return void (updates.later = true);
  if (act === "daily:on" || act === "daily:off") {
    // An old message must not undo a choice made in Settings since.
    if (typeof config.automaticUpdates !== "boolean")
      change("automaticUpdates", act === "daily:on");
    return;
  }
  if (act.startsWith("setup:")) return setup.open(act.slice(6));
  if (act === "micInput" && hub) {
    stop();
    hub.show();
    hub.notify("micInput");
    return;
  }
  if (act === "listen") return ui("listen");
  if (act !== "retry" && act !== "carry") return;
  // The microphone may still be streaming after a manual pause. Relinquish
  // focus from the Carry on button and listen for a fresh voice instruction.
  if (!request && voice) {
    if (busy || reviewing()) return;
    const token = epoch;
    return release()
      .then(() => {
        if (token !== epoch || !voice || busy) return;
        if (bar.isFocused()) {
          bar.hide();
          bar.showInactive();
        }
        ui("listening");
        ui("partial", "Listening — repeat your request");
      })
      .catch((e) => {
        if (token === epoch) stop(e.message);
      });
  }
  if (!request) return ui("listen");
  const local =
    shortcuts.match(request, config.language) || isWorkflow(request);
  settleAfterBarClick();
  run(
    act === "retry" || local
      ? request
      : "Carry on with this request. Part of it may already be done, so look at the screen first: " +
          request,
  );
});
// Windows: a Chrome window already showing the site gets the new address in
// that tab. False means open a new tab as usual.
async function reusePage(url) {
  if (process.platform !== "win32" || busy || voice || reviewing())
    return false;
  const token = epoch;
  const win = await desktop().findSite(url);
  if (token !== epoch) throw Error("Cancelled");
  if (!win) return false;
  const focused = await desktop().focus(win);
  if (token !== epoch) throw Error("Cancelled");
  if (!focused) throw Error("The browser window did not come to the front.");
  const target = driver.active();
  if (!target || String(require("koffi").address(target)) !== win.id)
    throw Error("Window changed");
  rememberAction("Switched to " + new URL(url).hostname);
  // Only the site was asked for: what plays there now stays.
  const { pathname, search } = new URL(url);
  if (pathname === "/" && !search) return true;
  // Once input has started, cancellation must never open another tab.
  const result = await act(
    [
      { action: "press", text: "primary+l", effect: "none" },
      { action: "type", text: url, effect: "none" },
      { action: "press", text: "enter", effect: "none" },
    ],
    true,
    target,
  );
  if (token !== epoch || result) throw Error("Window changed");
  return true;
}
function dropChain() {
  clearTimeout(chainTimer);
  chainTimer = null;
  chain = [];
  chainId++;
}
function scheduleNext(after, ms) {
  const id = chainId;
  const next = chain.shift();
  chainTimer = setTimeout(async () => {
    chainTimer = null;
    if (id !== chainId || busy || voice) return;
    try {
      await continueChain(next, after, id);
    } catch {
      if (id === chainId) stop("Could not continue this command.");
    } finally {
      stopper.sync();
    }
  }, ms);
}
// A site goes straight to Chrome. Anything else runs as a command that knows
// what was just done.
async function continueChain(text, after, id) {
  const handled = hub && (await hub.web(text, true));
  if (id !== chainId || busy || voice) return;
  if (handled) {
    if (handled !== "opened") return dropChain();
    if (chain.length) scheduleNext(text, 1500);
    return;
  }
  return run(text, after);
}
function queueFollowUp(input) {
  const later = potato.followUp.exec(input.trim());
  if (
    !later ||
    (!busy && !chainTimer) ||
    voice ||
    reviewing() ||
    chain.length >= 20
  )
    return false;
  chain.push(later[1]);
  stepNote(tr("Next: {text}", { text: later[1] }));
  return true;
}
function directOpen(text) {
  if (process.platform !== "win32" || isWorkflow(text)) return false;
  // Keep foreground permission through the first launch of a plan too.
  // Minimizing the dashboard first can activate an unrelated window.
  const task = desktopRequest(text);
  if (task?.kind === "visit") return true;
  if (task?.kind === "local") return task.step.action === "open";
  if (task)
    return (
      task.kind === "plan" &&
      task.steps[0]?.kind === "local" &&
      task.steps[0].step?.action === "open"
    );
  return (
    local(potato.splitCommand(text)[0], config.language)?.action === "open"
  );
}
async function run(input, after) {
  if (process.platform === "win32") refreshApplications();
  if (
    !isWorkflow(input) &&
    declinedAction(correctedLaunch(input, config.language))
  ) {
    dropChain();
    if (!busy) finish("No action taken.", "note");
    return;
  }
  if (after === undefined) {
    if (queueFollowUp(input)) return;
    dropChain();
  }
  // Do the first part now when it is a command of its own, and the rest after.
  let desktopIntent = !isWorkflow(input) && desktopRequest(input);
  if (!desktopIntent && !isWorkflow(input)) {
    input = correctedLaunch(input, config.language);
    const [head, rest] = potato.splitCommand(input);
    const firstTask = rest && desktopRequest(head);
    if (rest && (firstTask || local(head, config.language))) {
      desktopIntent = firstTask;
      input = head;
      chain.unshift(rest);
    }
  }
  lastPart = input;
  if (declinedAction(input)) {
    dropChain();
    finish("No action taken.", "note");
    return;
  }
  acted = false;
  changedStreak = 0;
  const command = numberCommand(
    potato.translateCommand(input),
    numbers.active,
    config.language,
  );
  if (command === undefined) numbers.clear();
  const step =
    command === undefined
      ? shortcuts.match(input, config.language)
      : { action: "numbers", command };
  const target = !step && pointTarget(input, config.language);
  const saved = isWorkflow(input);
  // File operations stay local on GNOME. Replay still requests sharing.
  const localWorkflow = driver.gnome && saved && managesWorkflows(input);
  if (!desktopIntent && !saved && !step && !configured() && !target) {
    dropChain();
    askToConnect(connectReply("none", { tr }));
    return;
  }
  if (live) live.interrupt();
  else cancel();
  memoryInput = request = input;
  if (desktopIntent?.kind !== "resume") pendingPlan = null;
  clearTimeout(idleTimer);
  const token = epoch;
  busy = true;
  stopper.sync();
  ui("busy", true);
  try {
    // Only grant a release window to Enter already held at submission.
    // A button submit or a later keypress must use the normal input guard.
    const enterHeld = driver.enterHeld?.();
    // Wayland has no local control map. Don't open GNOME's screen-sharing
    // dialog just to report that a number command has no matching control.
    if (!localWorkflow && (command === undefined || !compositor))
      await release();
    if (token !== epoch) return;
    if (enterHeld) {
      await waitInputRelease(token);
      if (token !== epoch) return;
    }

    // Without a shortcut for the app in front, the AI looks for the button.
    if (desktopIntent?.kind === "keys" && configured()) {
      await delay(35);
      const plan = await keysPlan(desktopIntent);
      if (token !== epoch) return;
      if (!plan) desktopIntent = null;
    }
    let message;
    if (desktopIntent) {
      await delay(35);
      if (token !== epoch) return;
      message = await performDesktop(desktopIntent);
      // The AI sees the page and can find what the quick lookup could not.
      if (message === unresolved && configured() && token === epoch)
        desktopIntent = null;
    }
    if (desktopIntent) {
      if (token === epoch)
        finish(
          message,
          asksProfile(message) ||
            ((["recall", "answer"].includes(desktopIntent.kind) ||
              (desktopIntent.kind === "studio" &&
                desktopIntent.op !== "run" &&
                !desktopIntent.also)) &&
              !message.startsWith("I don't have"))
            ? "reply"
            : uncertain(message) || desktopIntent.kind === "clarify"
              ? "note"
              : "done",
        );
    } else if (saved) {
      await delay(35);
      if (token !== epoch) return;
      const { signal } = guard;
      let kind = "done";
      const result = await runWorkflow(input, false, () => (kind = "reply"));
      if (token !== epoch || signal.aborted) return;
      // Taking over pauses a workflow like any other request.
      if (result.startsWith("Paused · ")) stop(result);
      else finish(tr(result), kind);
    } else if (step) {
      if (!["label", "open", "record"].includes(step.action)) await delay(35);
      if (token !== epoch) return;
      const previousLaunch =
        after && process.platform === "win32" && local(after, config.language);
      // A queued "move it left" still refers to the app we just opened,
      // even if another window appears between the two commands.
      const refersToLaunch =
        previousLaunch?.action === "open" &&
        operations.includes(step.action) &&
        step.text === "active";
      const bound =
        refersToLaunch ||
        (previousLaunch?.action === "open" &&
          isWindowsApp(previousLaunch.text) &&
          ["press", "type", "click", "double_click", "right_click"].includes(
            step.action,
          ));
      if (bound) {
        const current = await checkOpened(previousLaunch.text, {
          front: frontApp,
          timeout: 0,
          signal: guard.signal,
        });
        if (!current?.ok)
          return finish(
            "Which window should I use? The requested app is no longer in front.",
            "reply",
          );
        if (refersToLaunch) step.text = previousLaunch.text;
      }
      const result =
        step.action === "numbers"
          ? await navigate(step.command)
          : await act(
              [step],
              true,
              bound && ["type", "press"].includes(step.action)
                ? driver.active()
                : undefined,
            );
      if (token === epoch) {
        if (result !== movedTargetNote) shortcuts.completed(step);
        const done = tr("Done");
        // Advice about the numbers isn't a success. It goes in the bar.
        // So is another app opening in place of the one asked for.
        const note =
          result === movedTargetNote ||
          (step.action === "open" && !!result) ||
          (step.action === "numbers" && result && result !== done);
        finish(
          result || done,
          asksProfile(result) ? "reply" : note ? "note" : "done",
        );
      }
    } else {
      if (target) {
        arm();
        status(tr("Looking at your screen"));
      }
      if (await guard.point(input, config.language)) {
        if (token === epoch) finish(tr("Marked"));
        return;
      }
      if (token !== epoch) return;
      if (!configured()) {
        finish(tr("Couldn’t find that on your screen."), "reply");
        return;
      }
      const client = connect();
      const request = client.ask(
        after
          ? `Already done: "${after}". It is on the screen now. Next: ${input}`
          : input,
      );
      // Realtime starts its own epoch synchronously inside ask().
      const requestEpoch = epoch;
      await request.catch((e) => {
        if (requestEpoch === epoch) client.fail(e.message);
      });
    }
  } catch (e) {
    if (token === epoch) {
      if (e?.changed && reviewMode() === "never")
        finish(movedTargetNote, "note");
      else stop(e.message);
    }
  }
}
// The mouse pointer is Potato's dot in Potato's own windows and while Potato
// works in another app. Everywhere else it is the person's own pointer.
let dotCursor, dotTimer;
let dotUntil = 0;
let dotReady = false;
function showDotCursor() {
  if (process.platform !== "win32" || !dotReady) return;
  clearTimeout(dotTimer);
  const wait = dotUntil - Date.now();
  const working = executing !== undefined && executing === epoch;
  try {
    if (!working && wait <= 0 && !BrowserWindow.getFocusedWindow())
      return dotCursor?.restore();
    if (!dotCursor) {
      const { DotCursor, windowsCursors } = require("./dot-cursor");
      dotCursor = new DotCursor(windowsCursors());
      // Every way of quitting gives the person's own pointer back.
      process.once("exit", () => dotCursor.restore());
    }
    dotCursor.show(
      theme.accent(),
      screen.getPrimaryDisplay().scaleFactor,
      cursorSize(),
    );
    if (!working && wait > 0) dotTimer = setTimeout(showDotCursor, wait + 20);
  } catch (error) {
    console.error("The dot pointer could not be shown:", error.message);
  }
}
// On by default on Windows, where nothing else starts Potato from the keyboard.
const spaceShortcuts = () =>
  config.spaceShortcuts ?? process.platform === "win32";
const cursorSize = () => config.cursorSize ?? dotSizes.normal;
function windowFor(file, options) {
  const win = new BrowserWindow({
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
    ...options,
  });
  win.setAlwaysOnTop(true, "floating");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, file + ".html"));
  return win;
}
function cleanup() {
  explorer.stop();
  studio.close();
  stopSpaceWatch?.();
  dropChain();
  numbers.clear();
  guard.reset();
  epoch++;
  disarm();
  stopActiveWatch?.();
  stopActiveWatch = null;
  clearTimeout(idleTimer);
  clearTimeout(stopTimer);
  clearTimeout(clearMarks);
  updates.schedule(false);
  driver.close?.();
  closeLabelWorker();
  closeVision();
  live?.close();
  live = null;
  auth?.close();
  auth = null;
  whisper?.close();
  onDevice?.close();
  setup?.close();
}
if (relaunch) {
  app.relaunch({
    // An AppImage unmounts its own executable when it exits.
    execPath: process.env.APPIMAGE || process.execPath,
    args: [...process.argv.slice(1), "--ozone-platform=x11"],
  });
  app.exit();
} else if (
  !app.requestSingleInstanceLock({ waylandOnly }) ||
  process.argv.includes("--stop")
)
  app.quit();
else {
  // The page that studies clips reads the chosen files through this. It has to
  // be known before the app is ready.
  protocol.registerSchemesAsPrivileged([clipScheme]);
  app.whenReady().then(() => {
    if (process.platform === "win32") void loadStoreApps();
    dotReady = true;
    // Every window that shows the theme hears about a new one.
    theme.init(() => {
      refreshSettings();
      hub?.notify("sync");
    }, showDotCursor);
    // Focus moves between two Potato windows with a blur first.
    app.on("browser-window-focus", showDotCursor);
    app.on("browser-window-blur", () => setTimeout(showDotCursor, 60));
    screen.on("display-metrics-changed", showDotCursor);
    startedAtLogin = login.launchedAtLogin();
    locale = language(app.getPreferredSystemLanguages()[0] || app.getLocale());
    configPath = path.join(app.getPath("userData"), "preferences.json");
    if (driver.gnome) {
      const file = path.join(app.getPath("userData"), "gnome-session");
      driver.portal.token = {
        load: () => {
          try {
            return fs.readFileSync(file, "utf8");
          } catch {
            return null;
          }
        },
        save: (token) => fs.writeFileSync(file, token, { mode: 0o600 }),
      };
      // GNOME has its own stop button. Stop listening too, not just sharing.
      driver.portal.ended = (message) => {
        if (busy || voice) stop(message);
      };
    }
    if (fs.existsSync(configPath)) {
      try {
        const saved = JSON.parse(fs.readFileSync(configPath, "utf8"));
        if (saved && typeof saved === "object")
          config = waylandOnly ? { language: saved.language } : saved;
      } catch {
        console.warn("Could not read preferences. Using defaults.");
      }
    }
    studio.init({
      directory: app.getPath("userData"),
      documents: () => app.getPath("documents"),
      storage: safeStorage,
      sync: () => hub?.notify("sync"),
      notify: (body) => {
        const { Notification } = require("electron");
        if (Notification.isSupported())
          new Notification({ title: "Potato", body }).show();
      },
    });
    memory.init(
      path.join(app.getPath("userData"), "potato-history.enc"),
      safeStorage,
      config.rememberChats !== false,
    );
    packagedWhisper();
    useConnectorFolder(path.join(app.getPath("userData"), "connector"));
    // Voice works with every model here. Keep the choice of anyone who made one.
    if (whisper) config = { localVoice: true, ...config };
    if (!waylandOnly)
      config = {
        slow: true,
        ...config,
        onboarded: true,
        reviewMode: config.reviewMode || "matters",
      };
    session.defaultSession.setDisplayMediaRequestHandler(
      async (req, callback) => {
        if (!waylandOnly && recorder.owns(req.frame)) {
          try {
            const sources = await desktopCapturer.getSources({
              types: ["screen"],
              thumbnailSize: { width: 0, height: 0 },
            });
            const video =
              sources.find((s) => s.display_id === String(primary().id)) ||
              (sources.length === 1 ? sources[0] : null);
            return callback(video ? { video, audio: "loopback" } : {});
          } catch {
            return callback({});
          }
        }
        if (waylandOnly || req.frame !== bar.webContents.mainFrame)
          return callback({});
        const token = epoch;
        const selected = driver.gnome && driver.portal.bounds;
        if (driver.gnome && !selected) return callback({});
        try {
          const sources = await desktopCapturer.getSources({
            types: ["screen"],
            thumbnailSize: { width: 0, height: 0 },
          });
          if (token !== epoch) return callback({});
          if (driver.gnome) {
            const source =
              selected === driver.portal.bounds &&
              portalSource(sources, screen.getAllDisplays(), selected);
            return callback(source ? { video: source } : {});
          }
          const video =
            sources.find((s) => s.display_id === String(primary().id)) ||
            (sources.length === 1 ? sources[0] : null);
          callback(video ? { video } : {});
        } catch {
          callback({});
        }
      },
    );
    // GNOME forgets skipTaskbar when a window hides, then announces that it
    // “is ready” each time it returns. A toolbar never gets that notification.
    const type = driver.gnome ? { type: "toolbar" } : {};
    overlay = windowFor("overlay", {
      focusable: false,
      ...type,
      ...primary().bounds,
    });
    overlay.setIgnoreMouseEvents(true);
    bar = windowFor("bar", {
      ...compact,
      ...(mac ? { type: "panel" } : type),
    });
    visibility = new Visibility(bar, {
      // Windows 10 from 2004 on can leave a window out of screen pictures.
      stay:
        process.platform === "win32" &&
        +require("node:os").release().split(".")[2] >= 19041,
      cursor: () => screen.getCursorScreenPoint(),
      acting: () => executing !== undefined && executing === epoch,
    });
    bar.on("moved", hang);
    if (process.platform === "win32") {
      bar.on("show", () => sidebar.sync());
      bar.on("hide", () => sidebar.soon());
    }
    if (waylandOnly)
      bar.on("blur", () => {
        previous = undefined;
      });
    bar.setBounds(layout.place(primary().workArea, null));
    if (process.platform === "win32")
      stopActiveWatch = watchActiveWindow(bar, () => {
        previous = driver.active();
      });
    if (!waylandOnly) {
      onDevice = new OnDevice({
        programs: packagedPrograms("llama"),
        folder: path.join(app.getPath("userData"), "models"),
        changed: (state) => setup?.send("onDevice", state),
      });
      setup = new Setup({
        permissions: permissionState,
        transcribe: (audio, signal) =>
          transcribe(audio, fetch, signal, languageCode(config.language), tr),
        isScroll: (text) =>
          shortcuts.match(text, config.language)?.action === "scroll",
        stopListening: () => {
          ui("reset");
          bar.hide();
        },
        showBar: show,
        remember,
      });
    }
    const toggle = (fromDashboard = false) => {
      if (bar.isDestroyed()) return;
      if (!bar.isVisible() && setup?.pressed()) return;
      if (
        bar.isVisible() &&
        (bar.isFocused() || (hub && !voice && !busy && !reviewing()))
      ) {
        if (voice || busy || reviewing() || numbers.active) stop();
        bar.hide();
      } else if (fromDashboard) {
        visibility.parked = false;
        bar.showInactive();
      } else {
        open();
      }
    };
    hotkey = new Hotkey(globalShortcut, () => {
      // Control+Space always targets the floating panel, including notch Macs.
      if (mac && !bar.isDestroyed() && !bar.isVisible() && !busy && !voice)
        island?.hide();
      toggle();
    });
    if (mac && !waylandOnly) {
      island = new Island({
        active: () => !!(busy || voice || reviewing()),
        reviewing,
        // Hidden only to click under it, the bar is still the one showing.
        barVisible: () =>
          !bar.isDestroyed() && (bar.isVisible() || !!visibility?.parked),
        close: () => {
          stop();
          if (!bar.isDestroyed()) bar.hide();
          island.hide();
        },
        // A click on the island opens Potato itself, not the bar.
        open: () => (hub ? hub.show() : show()),
        tr,
      });
      island.start();
      // The island steps aside while the bar is up.
      bar.on("show", () => island.render());
      bar.on("hide", () => island.render());
    }
    // Two quick taps on Space turn Potato on, and off again. One tap on its
    // own mutes or unmutes it while it listens.
    // On Windows that is all it does: the island stays where it is.
    function spaceTwice() {
      if (setup?.pressed()) return;
      if (busy || voice || numbers.active || hub?.occupied())
        return hub ? hub.halt() : stop();
      if (!config.onboarded) return open();
      if (!bar.isVisible()) bar.showInactive();
      if (isLive(provider())) ui("listen");
      else hub?.listen();
    }
    function updateSpaceWatch() {
      stopSpaceWatch?.();
      stopSpaceWatch = null;
      if (!driver.spaceKey || waylandOnly || !spaceShortcuts()) return;
      stopSpaceWatch = watchDoubleSpace(
        driver.spaceKey,
        () => {
          if (
            bar.isDestroyed() ||
            performance.now() < ownKeysUntil ||
            reviewing()
          )
            return;
          if (process.platform === "win32") return spaceTwice();
          if (hub?.occupied()) return;
          const action = spaceAction({
            island: islandListens(),
            running: island ? island.running : !!(busy || voice),
            barVisible: bar.isVisible(),
            islandShown: !!island?.shown,
          });
          if (action === "stop") {
            stop();
            bar.hide();
            island?.hide();
            return;
          }
          if (setup?.pressed()) return;
          if (action === "island") return listenOnIsland();
          open();
          if (config.onboarded && isLive(provider())) ui("listen");
        },
        {
          onSingle: () => {
            if (setup?.trial || reviewing() || performance.now() < ownKeysUntil)
              return;
            if (voice) setMuted(!muted);
          },
        },
      );
    }
    updateSpaceWatch();
    // GNOME and the Wayland-only mode set their shortcut in the desktop.
    // Windows has none: two taps on Space start Potato there.
    const shortcutReady =
      !driver.gnome && !waylandOnly && process.platform !== "win32"
        ? hotkey.start(config.shortcut).then((value) => {
            shortcut = value;
            refreshSettings();
            hub?.notify("sync");
            presence.refresh();
          })
        : Promise.resolve();
    presence = new Presence({
      state: presenceState,
      choose,
      open: () => {
        // In tray-only mode there is no taskbar button to restore Potato.
        if (process.platform === "win32" && config.show === "bar" && hub)
          return hub.show();
        return show();
      },
      tr,
    });
    applyPresence();
    updates.later = true;
    // macOS activates the app on its first launch. That must not reveal a
    // login start; a later Dock click still opens the bar.
    app.on("activate", (_, visible) => {
      if (setup?.active) return visible ? undefined : setup.returnToWindow();
      if (startedAtLogin && !barReady) return;
      // With a notch, the Dock opens Potato itself; the bar waits to be asked.
      if (islandReady() && hub) return hub.show();
      open();
    });
    app.on("second-instance", (_, argv, _cwd, data) => {
      if (argv.includes("--stop")) {
        stop();
        if (!bar.isDestroyed()) bar.hide();
      } else if (argv.includes("--settings") && !waylandOnly)
        choose("settings");
      else if (
        !argv.includes(LOGIN_FLAG) &&
        Boolean(data?.waylandOnly) === waylandOnly
      )
        hub ? hub.show() : open();
    });
    function displayChanged(_event, _display, changedMetrics) {
      if (bar.isDestroyed()) return;
      if (
        displayMoved(changedMetrics) &&
        (busy || reviewing() || numbers.active || numberedEpoch === epoch)
      )
        stop(tr("Display changed. Ask again."));
      position();
      sidebar.place();
    }
    screen.on("display-metrics-changed", displayChanged);
    screen.on("display-removed", displayChanged);
    if (waylandOnly) screen.on("display-added", displayChanged);
    // Anything meant for the bar waits until it can hear it.
    const barLoaded = new Promise((resolve) =>
      bar.once("ready-to-show", () => {
        barReady = true;
        resolve();
      }),
    );
    // A login launch waits in the tray; the shortcut and tray menu still work.
    const begin = () => {
      if (startedAtLogin && waylandOnly) return;
      if (!waylandOnly) {
        // Voice matching was removed. Don't leave an old voiceprint behind.
        fs.rm(
          path.join(app.getPath("userData"), "potato-voice.enc"),
          { force: true },
          () => {},
        );
        hub = potato.start({
          speech: () => voices[chosenVoice(config.outputVoice)].windows,
          hidden: startedAtLogin,
          trayOnly: process.platform === "win32" && config.show === "bar",
          toggleBar: () => toggle(true),
          studio: (data) => studio.command(data),
          personal: (text) => !!studio.parse(text),
          // The Windows voice reports each sound for the lips. Null ends it.
          mouth: (id) => ui("viseme", id),
          stopKey: () => stopper.sync(),
          chats: () =>
            memory
              .chats()
              .map(({ question, answer, at }) => ({ question, answer, at })),
          clearChats: () => memory.clear(),
          taskSetting: async (op, value, win) => {
            if (
              op === "micDevice" &&
              typeof value === "string" &&
              /^[a-zA-Z0-9_+./=-]{0,256}$/.test(value)
            )
              write({ ...config, micDevice: value || undefined });
            if (
              op === "chatAudio" &&
              provider() === "chatgpt" &&
              typeof value === "boolean"
            )
              change("localVoice", !value);
            if (op === "spaceShortcuts" && typeof value === "boolean") {
              write({ ...config, spaceShortcuts: value });
              updateSpaceWatch();
            }
            if (op === "smartMouse" && typeof value === "boolean")
              write({ ...config, smartMouse: value });
            if (op === "sidebar" && typeof value === "boolean")
              setSidebar(value);
            if (op === "rememberChats" && typeof value === "boolean") {
              memory.set(value);
              write({ ...config, rememberChats: value });
            }
            if (op === "forgetMemory") {
              lastLaunch = undefined;
              studio.forget();
              memory.set(memory.persist);
              pendingPlan = null;
              journal.clear();
              layouts.recent = [];
            }
            if (op === "shareDesktop" && typeof value === "boolean") {
              journal.clear();
              write({ ...config, shareDesktop: value });
            }
            if (op === "routine" && typeof value === "boolean")
              change("reviewMode", value ? "never" : "matters");
            if (op === "mousePause" && typeof value === "boolean")
              change("pointerMode", value ? "standard" : "off");
            if (op === "forgetFile") taskFiles.current = null;
            if (op === "showFile")
              shell.showItemInFolder(
                await taskFiles.verified(taskFiles.current),
              );
            if (op === "chooseFile") {
              taskFiles.current = null;
              const selection = await dialog.showOpenDialog(win, {
                title: "Choose a file for Potato",
                properties: ["openFile"],
              });
              if (!selection.canceled && !busy && !voice)
                await taskFiles.remember(selection.filePaths[0], guard.signal);
            }
          },
          keys: () =>
            savedKeys(
              config,
              safeStorage,
              providerEnv,
              configured() ? provider() : undefined,
            ),
          keyText: (slot) =>
            savedKey(slot, config, safeStorage, providerEnv, provider()),
          removeKey: (slot) => {
            if (Object.values(slots).includes(slot) && config[slot])
              removeKey(slot);
          },
          wake: (state) => ui("wake", state),
          liveReplies: (enabled) => {
            write({ ...config, liveReplies: enabled });
            if (!enabled) ui("silence");
          },
          stop: () => {
            studio.interrupt();
            stop();
          },
          island: () => !!island?.available,
          scan: () => updates.scan(),
          install: (version) => updates.install(version),
          daily: (enabled) => change("automaticUpdates", enabled),
          state: () => ({
            barVisible:
              !bar.isDestroyed() && (bar.isVisible() || !!visibility.parked),
            taskFile:
              taskFiles.current && path.basename(taskFiles.current.file),
            chatAudioModels,
            updatable: updates.available,
            update: updates.status || { phase: "idle" },
            version: updates.current,
            daily: config.automaticUpdates !== false,
            packaged: app.isPackaged,
            configured: configured(),
            provider: configured() ? provider() : "local",
            model:
              voice && live?.sessionModel
                ? live.sessionModel
                : configured()
                  ? modelSettings(config, providerEnv)[provider()] || chosen
                  : "",
            direct: configured() && hearsDirectly() && config.voice !== false,
            chatAudio: !config.localVoice,
            voiceEnabled: config.voice !== false,
            packagedSpeech: !!whisper,
            active: !!(busy || voice || reviewing()),
            voice: !!voice,
            muted: !!muted,
            spaceShortcuts: spaceShortcuts(),
            spaceSupported: !!driver.spaceKey,
            smartMouse: linux ? undefined : config.smartMouse !== false,
            sidebar: process.platform === "win32" ? hasSidebar() : undefined,
            planProgress,
            studio: studio.snapshot(),
            rememberChats: memory.persist,
            canRemember: memory.available(),
            memoryCount: memory.chats().length,
            shareDesktop: !!config.shareDesktop,
            startingMic: awaitingMic,
            settingUp: !!setup?.active,
            micDevice: config.micDevice || "",
            liveReplies: config.liveReplies !== false,
            review: reviewMode(),
            mousePause: pauseMode() !== "off",
            shortcut: shortcut ? labels(shortcut).join(" + ") : "",
            macBarShortcut: mac
              ? (hotkey.extra || shortcut) === "Control+Space"
              : undefined,
          }),
          panel: async (page) => {
            if (["key", "server"].includes(page)) {
              bar.hide();
              setup.open(page);
              return;
            }
            await barLoaded;
            await show();
            ui("open", page === "ai" && !configured() ? "switch" : page);
          },
          reusePage,
          dropChain,
          queueFollowUp,
          directOpen,
          opened: (url, where) =>
            rememberAction("Opened " + new URL(url).hostname + " in " + where),
          dispatch: async (op, text) => {
            await barLoaded;
            // With a notch the island shows the request; the bar stays away.
            if (op === "voice" && islandListens()) return listenOnIsland();
            if (op === "send" && (islandReady() || directOpen(text))) {
              if (islandReady()) stepAside();
              previous = driver.active?.();
              ui("prepare");
              request = text;
              settleAfterBarClick();
              await run(text);
              return;
            }
            await show();
            ui("prepare");
            if (op === "voice") ui("listen");
            else if (op === "send") {
              request = text;
              settleAfterBarClick();
              await run(text);
            }
          },
        });
        // Keep keyboard focus on the dashboard. A background login launch
        // waits until the user actually opens or restores it.
        const revealBar = async () => {
          hub.window.removeListener("show", revealBar);
          hub.window.removeListener("restore", revealBar);
          await barLoaded;
          if (bar.isDestroyed() || visibility.parked || busy || reviewing())
            return;
          const hint = () =>
            shortcutReady.then(() => {
              if (
                shortcut &&
                !bar.isDestroyed() &&
                bar.isVisible() &&
                !voice &&
                !busy
              )
                ui("barHint", labels(hotkey.extra || shortcut));
            });
          if (bar.isVisible()) return hint();
          bar.once("show", hint);
          // Potato starts small, in the corner, and opens from there.
          if (sidebar.wanted()) return sidebar.sync();
          bar.showInactive();
        };
        hub.window.once("ready-to-show", () => {
          if (!startedAtLogin) return revealBar();
          hub.window.once("show", revealBar);
          hub.window.once("restore", revealBar);
        });
        bar.on("show", () => hub.notify("sync"));
        bar.on("hide", () => {
          ui("barHint", null);
          hub.notify("sync");
        });
        scheduleUpdates();
        return;
      }
      if (!waylandOnly && !config.onboarded)
        return setup.open(config.setupStep || "welcome");
      if (process.argv.includes("--settings") && !waylandOnly)
        return choose("settings");
      // With a notch Potato waits at the notch for double Space; the dashboard
      // has opened, and the bar waits to be asked for.
      if (!islandReady()) visibility.showOnReady(show, voice);
    };
    // The dashboard doesn't need the bar, so both load at the same time.
    if (waylandOnly) barLoaded.then(begin);
    else begin();
    bar.on("closed", () => {
      cleanup();
      app.quit();
    });
  });
}
// Finish the video before Potato closes, also for an update.
app.on("before-quit", (event) => {
  if (!recorder.active) return;
  event.preventDefault();
  recorder
    .stop()
    .catch(() => {})
    .then(() => app.quit());
});
app.on("will-quit", () => {
  tabReader?.stop();
  videoPlayer.stop();
  cleanup();
  globalShortcut.unregisterAll();
});
