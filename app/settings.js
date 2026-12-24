// Settings, one page at a time inside the bar. Changes apply at once. If one
// can't be saved, the control goes back and the page says why.
let page = "";
const here = () =>
  tr(
    prefs.platform === "darwin"
      ? "this Mac"
      : prefs.platform === "win32"
        ? "this PC"
        : "this computer",
  );
const set = async (name, value) =>
  applyPrefs(await sky.invoke("set", name, value));
// Run something from a page and show its problem there, not over it.
const attempt = (fn) => async (value) => {
  $("settings").querySelector(".problem")?.remove();
  try {
    await fn(value);
  } catch (error) {
    const text = tr(reason(error));
    $("settings").append(h("p.problem", { role: "alert" }, text));
    throw error;
  }
};
const quietly = (fn) => (value) => attempt(fn)(value).catch(() => {});
const languageName = (id) => {
  const entry = prefs.languages.find((l) => l.id === id);
  return entry?.native || entry?.label || tr("Automatic");
};
const askNames = {
  matters: "Moving, sending, buying, deleting",
  all: "Every click and keystroke",
  clicks: "Clicks and typing",
  never: "Allow always",
};
// When the access test last succeeded.
let tested = 0;
function accessRows() {
  const { input, screen, mic } = prefs.permissions;
  const fix = (action) => () =>
    prefs.platform === "darwin" && action !== "mic"
      ? sky.invoke("openSetup", "access").catch(fail)
      : sky.invoke("permissions", action).then(watchAccess, fail);
  const rows = [];
  const add = (title, detail, state, action) => {
    const off = ["allow", "settings", "help", "restricted"].includes(state);
    rows.push({
      off,
      node: off
        ? h(
            "button.ln",
            { onclick: fix(action), disabled: state === "restricted" },
            h("span.st.no"),
            words(
              title,
              state === "restricted"
                ? tr("Turned off by whoever manages this computer")
                : detail,
            ),
            h(
              "span.r",
              null,
              h(
                "span.btn.sec.sm",
                null,
                tr(state === "help" ? "Help" : "Turn on"),
              ),
            ),
          )
        : row(title, detail, tr("On"), "ok"),
    });
  };
  if (prefs.voice) add(tr("Microphone"), tr("To hear you"), mic, "mic");
  if (prefs.platform === "win32") return rows;
  const action = prefs.platform === "linux" ? "help" : "input";
  add(
    tr("Click and type"),
    tr("Only when you ask for something"),
    input,
    action,
  );
  add(
    tr("See your screen"),
    tr("To find the right button"),
    screen,
    prefs.platform === "linux" ? "help" : "screen",
  );
  return rows;
}
// Access changes in System Settings. Notice when people come back.
async function watchAccess() {
  applyPrefs(await sky.invoke("settings"));
}
window.addEventListener("focus", () => {
  if (page === "access" || page === "main") watchAccess().catch(() => {});
});

function aiLine() {
  if (!prefs.configured) return tr("Not set up yet");
  const name = modelName(prefs.model);
  return tr(serviceName(prefs.provider)) + (name ? ", " + name : "");
}
function aiStatus() {
  const id = prefs.provider;
  if (id === "chatgpt") return tr("Signed in");
  if (["here", "ollama", "studio", "minicpm"].includes(id))
    return tr("On {computer}", { computer: here() });
  const saved = prefs.credentials[id];
  if (id === "custom") return prefs.customBaseUrl;
  return saved?.env
    ? tr("Key from {variable}", { variable: saved.env })
    : tr("Key saved on {computer}", { computer: here() });
}
const connect = (connection, model) =>
  sky.invoke("connect", { connection, model }).then(applyPrefs);

// Identify the destination even when a model or permission changes the rows.
const section = (name, title, detail, props) =>
  opens(title, detail, () => go(name), { ...props, "data-page": name });

const voiceTitle = () =>
  prefs.outputVoices.find((v) => v.value === prefs.outputVoice).title;

const themeNames = {
  light: "Light",
  dark: "Dark",
  system: "System",
};

// The dot changes while the slider moves, so its size can be seen at once.
function cursorSlider() {
  const { least, most } = prefs.cursorSizes;
  const range = h("input", {
    type: "range",
    min: String(least),
    max: String(most),
    "aria-label": tr("Cursor size"),
  });
  range.value = prefs.cursorSize;
  range.oninput = () =>
    quietly((value) => set("cursorSize", value))(Number(range.value));
  return h("label.cursorSize", null, h("span", null, tr("Cursor size")), range);
}
// Three ready sizes, or any size with the sliders or the island's own corner.
const islandSizes = {
  Small: { width: 270, height: 90 },
  Medium: { width: 300, height: 101 },
  Large: { width: 420, height: 136 },
};
function islandSlider(side, label) {
  const { least, most } = prefs.islandSizes[side];
  const value = h("span", null, String(resting[side]));
  const range = h("input", {
    type: "range",
    min: String(least),
    max: String(most),
    "aria-label": tr(label),
  });
  range.value = resting[side];
  range.oninput = () => {
    const next = { ...resting, [side]: Number(range.value) };
    sizeTo(next.width, next.height);
    value.textContent = range.value;
  };
  range.onchange = () => quietly(saveIsland)();
  return h("label.cursorSize", null, h("span", null, tr(label)), range, value);
}
const pages = {
  dimensions() {
    const names = Object.keys(islandSizes);
    const pick = attempt((name) => {
      setIsland(islandSizes[name]);
      return saveIsland();
    });
    return [
      segments(
        tr("Dimensions"),
        names.map((name) => [name, tr(name)]),
        names.find(
          (name) =>
            islandSizes[name].width === resting.width &&
            islandSizes[name].height === resting.height,
        ),
        pick,
      ),
      islandSlider("width", "Width"),
      islandSlider("height", "Height"),
      tip(tr("You can also pull the island’s bottom right corner.")),
      btn("sec", tr("Use the standard size"), () =>
        pick("Medium").catch(() => {}),
      ),
    ];
  },
  themes() {
    const color = h("div");
    const pick = async (value) =>
      Object.assign(prefs, await sky.invoke("set", "themeColor", value));
    const show = () =>
      color.replaceChildren(
        h(".lab", null, tr("Button color")),
        colorPicker(prefs.themeColor, pick),
        btn(
          "sec",
          tr("Use green"),
          attempt(async () => {
            await pick(prefs.themeStart);
            show();
          }),
        ),
      );
    show();
    return [
      segments(
        tr("Themes"),
        Object.entries(themeNames).map(([value, name]) => [value, tr(name)]),
        prefs.theme,
        attempt(async (value) => {
          Object.assign(prefs, await sky.invoke("set", "theme", value));
          refresh();
        }),
      ),
      color,
      ...(prefs.platform === "win32" ? [cursorSlider()] : []),
    ];
  },
  voices() {
    const { owner } = prefs;
    const known = owner?.enrolled || owner?.broken;
    return [
      owner?.supported && h(".lab", null, tr("Input voice")),
      owner?.supported &&
        known &&
        toggles(
          tr("Only my voice"),
          tr(
            owner.broken
              ? "Your voiceprint can’t be read. Teach it again."
              : "Potato ignores everyone else",
          ),
          owner.on,
          attempt((on) =>
            sky.invoke("ownerVoice", on ? "on" : "off").then(applyPrefs),
          ),
        ),
      owner?.supported &&
        opens(
          tr(known ? "Teach it again" : "Teach Potato your voice"),
          tr("Read five short lines aloud"),
          () => sky.invoke("ownerVoice", "teach").catch(fail),
        ),
      h(".lab", null, tr("Output voice")),
      choices(
        tr("Output voice"),
        prefs.outputVoices.map((v) => ({
          value: v.value,
          title: tr(v.title),
          detail: tr(v.detail),
        })),
        prefs.outputVoice,
        attempt((value) => set("outputVoice", value)),
      ),
      tip(
        tr(
          prefs.provider === "gemini"
            ? "You hear the new voice in your next conversation."
            : "Your AI replies in text, so the closest Windows voice reads it. Gemini Live sounds more natural.",
        ),
      ),
    ];
  },
  main() {
    const off = accessRows().some((r) => r.off);
    const places =
      prefs.platform === "darwin" ? ["Menu bar", "Dock"] : ["Tray", "Taskbar"];
    return [
      section("ai", tr("Your AI"), aiLine()),
      section(
        "voice",
        tr("Voice"),
        !prefs.voice
          ? tr("Off")
          : prefs.hears === "ai"
            ? tr("Heard by {service}", {
                service: tr(serviceName(prefs.provider)),
              })
            : tr("Turned into text on {computer}", { computer: here() }),
      ),
      section(
        "voices",
        tr("Voices"),
        tr("{voice} answers", { voice: tr(voiceTitle()) }),
      ),
      section("ask", tr("Ask before"), tr(askNames[prefs.reviewMode])),
      section(
        "access",
        tr("Access"),
        tr(off ? "Something is off" : "Everything is on"),
        { warn: off },
      ),
      prefs.platform !== "win32" &&
        section(
          "shortcut",
          tr("Shortcut"),
          prefs.shortcutKeys.join(" ") || tr("Not set"),
          { warn: !prefs.shortcutKeys.length && !prefs.shortcutFixed },
        ),
      section("themes", tr("Themes"), tr(themeNames[prefs.theme])),
      section(
        "dimensions",
        tr("Dimensions"),
        resting.width + " × " + resting.height,
      ),
      prefs.platform !== "linux" &&
        row(
          tr("Show Potato in"),
          "",
          segments(
            tr("Show Potato in"),
            [
              ["bar", tr(places[0])],
              ["dock", tr(places[1])],
              ["both", tr("Both")],
            ],
            prefs.show,
            attempt((value) => set("show", value)),
          ),
        ),
      prefs.startAtLoginAvailable &&
        toggles(
          tr("Open at login"),
          "",
          prefs.startAtLogin,
          attempt((on) => sky.invoke("startAtLogin", on).then(applyPrefs)),
        ),
      section("more", tr("More"), "", {
        value: tr("Version {version}", { version: prefs.version }),
      }),
    ];
  },
  ai() {
    const service = serviceFor(prefs.provider);
    const chat = prefs.provider === "chatgpt";
    const list = chat
      ? chatModels.map((m) => ({ ...m, connection: "chatgpt" }))
      : (service?.models || []).filter((m) => !m.live || m.id === prefs.model);
    const current = prefs.provider + " " + prefs.model;
    const key = (m) => m.connection + " " + m.id;
    if (prefs.model && !list.some((m) => key(m) === current))
      list.push({
        connection: prefs.provider,
        id: prefs.model,
        name: modelName(prefs.model),
        detail: tr("The one you chose"),
      });
    const pair = livePair(prefs.provider);
    const live = isLive(prefs.provider);
    const name = tr(serviceName(prefs.provider));
    return [
      section(
        "switch",
        name,
        prefs.configured ? aiStatus() : tr("Not set up yet"),
        { value: tr("Switch") },
      ),
      list.length > 0 && h(".lab", null, tr("Model")),
      list.length > 0 &&
        choices(
          tr("Model"),
          list.map((m, i) => ({
            value: key(m),
            title: m.name,
            detail: tr(m.detail),
            badge: chat
              ? prefs.chatAudioModels?.includes(m.id) && tr("Voice")
              : !i && list.length > 1 && !live && tr("Suggested"),
          })),
          current,
          attempt((value) => {
            const at = value.indexOf(" ");
            return connect(value.slice(0, at), value.slice(at + 1));
          }),
        ),
      (chat ||
        browsable.includes(prefs.provider) ||
        ["custom", "ollama"].includes(prefs.provider)) &&
        section("models", tr("More models"), ""),
      chat &&
        row(
          tr("Speed"),
          tr("Fast uses more of your plan"),
          segments(
            tr("Speed"),
            [
              ["", tr("Normal")],
              ["priority", tr("Fast")],
            ],
            prefs.speed === "ultrafast" ? "priority" : prefs.speed,
            attempt((value) => set("speed", value)),
          ),
        ),
      pair &&
        toggles(
          tr("Live conversation"),
          live
            ? tr("Your voice and screen go to {service} while you talk", {
                service: name,
              })
            : tr("Follows along as you talk. Costs more."),
          live,
          attempt((on) => {
            const next = on ? pair.live : pair.quiet;
            return connect(next.connection, next.id);
          }),
        ),
    ];
  },
  models() {
    const list = h("div", null, tip(tr("Looking…")));
    const find = h("input.find", {
      placeholder: tr("Search models"),
      "aria-label": tr("Search models"),
    });
    sky.invoke("models").then(
      (models) => {
        find.oninput = () => {
          const query = find.value.trim().toLowerCase();
          const shown = models
            .filter((m) => m.id.toLowerCase().includes(query))
            .slice(0, 60);
          list.replaceChildren(
            shown.length
              ? choices(
                  tr("Model"),
                  shown.map((m) => ({
                    value: m.id,
                    title: modelName(m.id),
                    detail: modelName(m.id) === m.id ? "" : m.id,
                  })),
                  prefs.model,
                  attempt(async (id) => {
                    await connect(prefs.provider, id);
                    go("ai");
                  }),
                )
              : tip(tr("Nothing found. Only models that can see are listed.")),
          );
        };
        find.oninput();
      },
      (error) => list.replaceChildren(tip(tr(reason(error)), "warn")),
    );
    return [find, list];
  },
  switch() {
    const setup = (step) => () => sky.invoke("openSetup", step).catch(fail);
    return [
      opens("ChatGPT", tr("Uses the plan you already have"), setup("chatgpt")),
      opens(
        tr("API key"),
        tr("OpenAI, Google, OpenRouter, Vercel and more"),
        setup("key"),
      ),
      opens(
        tr("Your own server"),
        tr("On your network or online"),
        setup("server"),
      ),
      tip(tr("Your current AI stays connected until the new one works.")),
    ];
  },
  voice() {
    return [
      toggles(
        tr("Voice"),
        tr(prefs.voice ? "Say it instead of typing" : "You can still type"),
        prefs.voice,
        attempt((on) => set("voice", on)),
      ),
      section("language", tr("Language"), languageName(prefs.language)),
      prefs.voice &&
        toggles(
          tr("Start listening when Potato opens"),
          prefs.hears === "ai" &&
            tr(
              "Your voice and screen go to {service} until you stop. This can cost money.",
              { service: tr(serviceName(prefs.provider)) },
            ),
          prefs.autoListen,
          attempt((on) => set("autoListen", on)),
        ),
      tip(
        prefs.hears === "ai"
          ? tr("{service} hears you directly while you talk.", {
              service: tr(serviceName(prefs.provider)),
            })
          : tr(
              "Speech is turned into text on {computer}. The sound is never saved or sent.",
              { computer: here() },
            ),
      ),
    ];
  },
  language() {
    const find = h("input.find", {
      placeholder: tr("Search {count} languages", {
        count: prefs.languages.length,
      }),
      "aria-label": tr("Search languages"),
    });
    const list = h("div");
    const all = [
      {
        value: "auto",
        title: tr("Automatic"),
        detail: tr("Switches as you do"),
        badge: tr("Suggested"),
      },
      ...prefs.languages.map((l) => ({
        value: l.id,
        title: l.native || l.label,
        detail:
          l.whisper === false && prefs.hears === "here"
            ? tr("Typing only")
            : l.native && l.native !== l.label
              ? l.label
              : "",
      })),
    ];
    find.oninput = () => {
      const query = find.value.trim().toLowerCase();
      const shown = all.filter(
        (l) =>
          // Some have no name on this computer. A search by code finds them.
          (query || l.title !== l.value) &&
          (l.value + " " + l.title + " " + l.detail)
            .toLowerCase()
            .includes(query),
      );
      list.replaceChildren(
        shown.length
          ? choices(
              tr("Language"),
              shown,
              prefs.language,
              attempt((id) => set("language", id)),
            )
          : tip(tr("No language with that name.")),
      );
    };
    find.oninput();
    return [find, list];
  },
  ask() {
    const never = prefs.reviewMode === "never";
    return [
      choices(
        tr("Ask before"),
        [
          {
            value: "matters",
            title: tr("Only when it matters"),
            detail: tr("Moving, sending, buying, deleting or recording."),
            badge: tr("Suggested"),
          },
          {
            value: "all",
            title: tr("Every click and keystroke"),
            detail: tr("Slower. You approve each step."),
          },
          {
            value: "never",
            title: tr("Allow always"),
            detail: tr(
              "Potato never asks. Everything you request runs automatically, and it fixes its own mistakes.",
            ),
          },
        ],
        prefs.reviewMode,
        attempt((mode) => set("reviewMode", mode)),
      ),
      tip(
        tr(
          never
            ? "A wrong click could send, buy or delete something. Stop still works at any time."
            : "You can always say or press Stop.",
        ),
        never && "warn",
      ),
    ];
  },
  access() {
    // The page is drawn again after a test, so the result is kept for it.
    const note =
      Date.now() - tested < 10000
        ? tip(tr("Tested just now. Everything works."), "ok")
        : tip(tr("The test stays on {computer}.", { computer: here() }));
    const test = btn("sec", tr("Test everything"), async () => {
      test.disabled = true;
      test.textContent = tr("Testing…");
      try {
        prefs.permissions = await sky.invoke("testAccess");
        tested = Date.now();
        if (page === "access") go("access");
      } catch (error) {
        note.textContent = tr(reason(error));
        note.className = "tip warn";
      } finally {
        test.disabled = false;
        test.textContent = tr("Test everything");
      }
    });
    return [...accessRows().map((r) => r.node), note, two(test)];
  },
  shortcut() {
    if (prefs.shortcutFixed)
      return [
        tip(
          tr(
            "Your desktop doesn’t let apps set this. Add a shortcut in its keyboard settings that opens Potato.",
          ),
        ),
      ];
    return [
      caps(prefs.shortcutKeys),
      tip(tr("Opens and hides Potato from any app.")),
      two(btn("sec", tr("Change"), () => recordShortcut())),
    ];
  },
  more() {
    return [
      section(
        "instructions",
        tr("Instructions"),
        tr("How Potato should work with you"),
      ),
      prefs.reviewMode !== "never" &&
        row(
          tr("Pause when I move the mouse"),
          "",
          segments(
            tr("Pause when I move the mouse"),
            [
              ["sensitive", tr("Easily")],
              ["standard", tr("Normal")],
              ["controller", tr("Less")],
              ["off", tr("Off")],
            ],
            prefs.pointerMode,
            attempt((mode) => set("pointerMode", mode)),
          ),
        ),
      toggles(
        tr("Slower mouse"),
        tr("So you can follow along"),
        prefs.slow,
        attempt((on) => set("slow", on)),
      ),
      prefs.controlNames &&
        prefs.provider !== "minicpm" &&
        toggles(
          tr("Share button names"),
          tr("Helps your AI find things. Names can include private text."),
          prefs.shareControls,
          attempt((on) => set("shareControls", on)),
        ),
      section("updates", tr("Updates"), ""),
      opens(tr("Set up again"), "", () =>
        sky.invoke("openSetup", "welcome").catch(fail),
      ),
    ];
  },
  instructions() {
    const area = h("textarea.area", {
      "aria-label": tr("Instructions"),
      placeholder: tr("For example: use metric units, and keep emails short."),
      maxlength: 3000,
      dir: "auto",
    });
    area.value = prefs.preferences;
    return [
      area,
      tip(
        tr("Sent to {service} with your requests. Don’t put passwords here.", {
          service: tr(serviceName(prefs.provider)),
        }),
      ),
      two(
        btn(
          "pri",
          tr("Save"),
          quietly(async () => {
            await set("preferences", area.value);
            go("more");
          }),
        ),
      ),
    ];
  },
  updates() {
    return [
      row("Potato " + prefs.version, "Beta", ""),
      tip("Updates are manual in this beta."),
    ];
  },
};
const titles = {
  ai: ["Your AI", "main"],
  models: ["More models", "ai"],
  switch: ["Switch AI", "ai"],
  voice: ["Voice", "main"],
  voices: ["Voices", "main"],
  language: ["Language", "voice"],
  ask: ["Ask before", "main"],
  access: ["Access", "main"],
  shortcut: ["Shortcut", "main"],
  themes: ["Themes", "main"],
  dimensions: ["Dimensions", "main"],
  more: ["More", "main"],
  instructions: ["Instructions", "more"],
  updates: ["Updates", "more"],
};

let recording = false;
function stopRecording() {
  if (!recording) return;
  recording = false;
  window.removeEventListener("keydown", onShortcutKey, true);
}
// Electron's names for the keys. The physical key counts, so the shortcut
// stays the same on every keyboard layout.
function keyOf({ code }) {
  if (code === "Space") return "Space";
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^F\d{1,2}$/.test(code)) return code;
  return {
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    Enter: "Enter",
    Tab: "Tab",
  }[code];
}
async function onShortcutKey(event) {
  event.preventDefault();
  event.stopPropagation();
  if (event.code === "Escape") return cancelRecording();
  const key = keyOf(event);
  if (!key || event.repeat) return;
  const held = [
    event.metaKey && (prefs.platform === "darwin" ? "Command" : "Super"),
    event.ctrlKey && "Control",
    event.altKey && "Alt",
    event.shiftKey && "Shift",
  ].filter(Boolean);
  stopRecording();
  const result = await sky
    .invoke("shortcut", "change", [...held, key].join("+"))
    .catch(() => ({ error: "unsuitable" }));
  if (!result?.error) return go("shortcut");
  const owner =
    result.owner === "input"
      ? tr("switching keyboards")
      : result.owner === "system" || !result.owner
        ? ""
        : result.owner;
  draw1(
    "Shortcut",
    "shortcut",
    result.keys?.length ? caps(result.keys) : caps([]),
    tip(
      result.error === "unsuitable"
        ? tr("Hold Control, Option or Command and press another key with it.")
        : owner
          ? tr("{app} already uses this one. Pick another.", { app: owner })
          : tr("Another app already uses this one. Pick another."),
      "warn",
    ),
    two(
      btn(
        "sec",
        tr("Keep {keys}", { keys: prefs.shortcutKeys.join(" ") }),
        () => go("shortcut"),
      ),
      btn("pri", tr("Try again"), () => recordShortcut()),
    ),
  );
}
function cancelRecording() {
  stopRecording();
  sky.invoke("shortcut", "cancel");
  go("shortcut");
}
async function recordShortcut() {
  await sky.invoke("shortcut", "record");
  recording = true;
  const box = caps([], "rec");
  box.append(tr("Press the keys you want"));
  draw1(
    "Shortcut",
    "shortcut",
    box,
    tip(
      tr(
        prefs.platform === "darwin"
          ? "Use Control, Option or Command with another key."
          : "Use Ctrl or Alt with another key.",
      ),
    ),
    two(btn("sec", tr("Cancel"), cancelRecording)),
  );
  window.addEventListener("keydown", onShortcutKey, true);
}

// Draw a page under its title. The main page also
// keeps the bar on top, and its Back closes Settings.
function draw1(title, back, ...nodes) {
  const main = !title;
  // The island stays in view while its size is chosen.
  measuring = title === "Dimensions";
  panel.classList.toggle("paged", !main && !measuring);
  $("settings").replaceChildren(
    ...(main
      ? [
          h(
            ".head",
            null,
            round("", tr("Back"), "back", closeSettings),
            h("span", { role: "heading", "aria-level": "1" }, tr("Settings")),
          ),
        ]
      : [
          h(
            ".head",
            null,
            round("", tr("Back"), "back", () => go(back)),
            h(
              "span",
              { role: "heading", "aria-level": "1", tabindex: "-1" },
              tr(title),
            ),
            round(
              "",
              tr("Hide options"),
              "up",
              () => {
                closeSettings();
              },
              { style: "margin-left:auto" },
            ),
          ),
        ]),
    ...nodes.flat().filter(Boolean),
  );
}
const positions = new Map();
function go(next) {
  stopRecording();
  const settings = $("settings");
  const from = page;
  const [title, back] = titles[next] || [];
  if (back === from) positions.set(from, settings.scrollTop);
  page = next;
  draw1(title, back, pages[next]());
  const opener = settings.querySelector(`[data-page="${from}"]`);
  settings.scrollTop = opener ? (positions.get(next) ?? 0) : 0;
  refresh();
  if (opener) return opener.focus();
  // Start at the search field or the title, so Tab reaches the controls next.
  if (next !== "main")
    settings.querySelector("input.find, [role=heading]").focus();
}
// The options fold away after ten quiet seconds. Words that aren't saved yet
// and a check that is still running keep them open.
let folding;
function keepOpen() {
  clearTimeout(folding);
  if ($("settings").hidden) return;
  folding = setTimeout(() => {
    const area = $("settings").querySelector("textarea");
    const testing =
      page === "access" && $("settings").querySelector(":disabled");
    if (recording || testing || (area && area.value !== prefs.preferences))
      return keepOpen();
    closeSettings();
  }, 10000);
}
for (const name of ["pointermove", "pointerdown", "wheel", "keydown", "input"])
  window.addEventListener(name, keepOpen, { capture: true, passive: true });
function openSettings(next = "main") {
  if (prefs?.wayland) return;
  closeSheet();
  positions.clear();
  page = "";
  $("settings").hidden = false;
  go(Object.hasOwn(pages, next) ? next : "main");
  keepOpen();
}
function closeSettings() {
  if (recording) sky.invoke("shortcut", "cancel");
  stopRecording();
  $("settings").hidden = true;
  $("settings").replaceChildren();
  measuring = false;
  panel.classList.remove("paged");
  page = "";
  refresh();
  input.focus();
}
function settingsBack() {
  const back = titles[page]?.[1];
  if (back) go(back);
  else closeSettings();
}
// Draw the open page again when something changed, but keep the place, what
// is being typed and the focused control.
function applyPrefs(next) {
  const before = prefs?.theme;
  prefs = next;
  if (prefs.island && !sizing) setIsland(prefs.island);
  input.lang = prefs.language === "auto" ? "" : prefs.language;
  refresh();
  if (
    !page ||
    recording ||
    sizing ||
    ["instructions", "models", "language"].includes(page) ||
    // Keep the pen where it is while its colors change.
    (page === "themes" && before === prefs.theme)
  )
    return;
  const top = $("settings").scrollTop;
  const list = () => [...$("settings").querySelectorAll("button, input")];
  const at = list().indexOf(document.activeElement);
  const [title, back] = titles[page] || [];
  draw1(title, back, pages[page]());
  $("settings").scrollTop = top;
  list()[at]?.focus({ preventScroll: true });
}

$("options").onclick = () => {
  if (!$("settings").hidden) return closeSettings();
  // Listening and work go on behind the options.
  openSettings();
};
sky
  .invoke("settings")
  .then(async (saved) => {
    setPlatform(saved.platform);
    setUiLanguage(saved.locale);
    applyPrefs(saved);
    // A login launch stays quiet: no microphone, screen or ChatGPT process
    // until the bar is opened and the person asks.
    if (!saved.wayland && !saved.startedAtLogin && saved.onboarded) {
      if (saved.autoListen && saved.voice) await beginVoice(true);
      else if (saved.provider === "chatgpt") sky.send("warm");
    }
    settled = true;
    offer();
  })
  .catch(fail);
