// Small builders shared by Potato's windows. Text always goes in as text, so
// a page, a file name or an AI reply can't add markup to these windows.
const icon = (body) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "i");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = body;
  return svg;
};
const icons = {
  go: '<path d="m9.5 6 6 6-6 6"/>',
  mic: '<path d="M12 3a3.2 3.2 0 0 1 3.2 3.2v4.6a3.2 3.2 0 0 1-6.4 0V6.2A3.2 3.2 0 0 1 12 3ZM5.8 11a6.2 6.2 0 0 0 12.4 0M12 17.2V21M9 21h6"/>',
  micOff:
    '<path d="M8.8 8.8v2a3.2 3.2 0 0 0 5.2 2.5M15.2 10V6.2a3.2 3.2 0 0 0-6.1-1.4M5.8 11a6.2 6.2 0 0 0 10.2 4.7M18.2 11a6 6 0 0 1-.5 2.4M12 17.2V21M9 21h6M4.5 4.5l15 15"/>',
  down: '<path d="m6 9.5 6 6 6-6"/>',
  up: '<path d="m6 14.5 6-6 6 6"/>',
  pencil:
    '<path d="M5 19l1-4.2L15.8 5a1.9 1.9 0 0 1 2.7 0l.5.5a1.9 1.9 0 0 1 0 2.7L9.2 18ZM13.8 7l3.2 3.2"/>',
  back: '<path d="M19 12H5.5M11 6.5 5.5 12l5.5 5.5"/>',
  stop: '<rect x="7.5" y="7.5" width="9" height="9" rx="1.8" fill="currentColor" stroke="none"/>',
  gear: '<path d="M10.4 5.5L10.8 3.1L13.2 3.1L13.6 5.5L15.5 6.3L17.5 4.8L19.2 6.5L17.7 8.5L18.5 10.4L20.9 10.8L20.9 13.2L18.5 13.6L17.7 15.5L19.2 17.5L17.5 19.2L15.5 17.7L13.6 18.5L13.2 20.9L10.8 20.9L10.4 18.5L8.5 17.7L6.5 19.2L4.8 17.5L6.3 15.5L5.5 13.6L3.1 13.2L3.1 10.8L5.5 10.4L6.3 8.5L4.8 6.5L6.5 4.8L8.5 6.3ZM12 9.4a2.6 2.6 0 1 1 0 5.2a2.6 2.6 0 1 1 0-5.2Z"/>',
  send: '<path d="M12 19V5.5M6.5 11 12 5.5l5.5 5.5"/>',
  close: '<path d="m7.5 7.5 9 9M16.5 7.5l-9 9"/>',
  chat: '<path d="M6 4.5h12A2.5 2.5 0 0 1 20.5 7v7a2.5 2.5 0 0 1-2.5 2.5h-6.5L7 20.5v-4H6A2.5 2.5 0 0 1 3.5 14V7A2.5 2.5 0 0 1 6 4.5ZM8 10.5h8"/>',
  here: '<path d="M5.5 5h13a1 1 0 0 1 1 1v9.5h-15V6a1 1 0 0 1 1-1ZM2.5 18.5h19M12 8.2v4.6M9.7 10.5l2.3 2.3 2.3-2.3"/>',
  server:
    '<path d="M5 4.5h14a1 1 0 0 1 1 1V10H4V5.5a1 1 0 0 1 1-1ZM4 13h16v5.5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1ZM7.5 7.3h.1M7.5 16.3h.1M11 7.3h5.5M11 16.3h5.5"/>',
  lock: '<path d="M6.5 10.5h11A1.5 1.5 0 0 1 19 12v6.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5V12a1.5 1.5 0 0 1 1.5-1.5ZM8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5M12 14v2.5"/>',
  key: '<path d="M8 8.5a4 4 0 1 1 0 8a4 4 0 1 1 0-8ZM12 12.5h8.5v3M17 12.5v2.5"/>',
};
const draw = (name) => icon(icons[name]);

// h("button.btn.pri", { onclick }, "Continue")
function h(name, props, ...children) {
  const [tag, ...classes] = name.split(".");
  const node = document.createElement(tag || "div");
  if (classes.length) node.className = classes.join(" ");
  if (tag === "button") node.type = "button";
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key.startsWith("on")) node[key] = value;
    else if (key === "style") node.style.cssText = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}
const platformName = (platform) =>
  platform === "darwin" ? "mac" : platform === "win32" ? "win" : "linux";
// Corner shapes follow the system. Only macOS uses the round ones.
function setPlatform(platform) {
  document.documentElement.classList.add(platformName(platform));
  if (platform !== "darwin") document.documentElement.classList.add("win");
}
const btn = (kind, text, onclick, props) =>
  h("button.btn." + kind, { onclick, ...props }, text);
const two = (...buttons) => h(".two", null, ...buttons);
const round = (kind, label, name, onclick, props) =>
  h(
    "button.rnd" + (kind && "." + kind),
    { "aria-label": label, title: label, onclick, ...props },
    draw(name),
  );
const words = (title, detail, warn) =>
  h(
    "div",
    null,
    title,
    detail && h("small" + (warn ? ".warn" : ""), null, detail),
  );
// A row that opens something. It shows its current value.
const opens = (title, detail, onclick, { value, warn, ...props } = {}) =>
  h(
    "button.ln",
    { onclick, ...props },
    words(title, detail, warn),
    h("span.r", null, value, draw("go")),
  );
const row = (title, detail, right, status) =>
  h(
    ".ln",
    null,
    status && h("span.st." + status),
    words(title, detail),
    right && h("span.r", null, right),
  );
// The whole row flips the switch. If saving fails it flips back and says why.
function toggles(title, detail, on, change, props) {
  const node = h(
    "button.ln",
    { role: "switch", "aria-checked": String(!!on), ...props },
    words(title, detail),
    h("span.r", null, h("span.sw")),
  );
  node.onclick = async () => {
    const next = node.getAttribute("aria-checked") !== "true";
    node.setAttribute("aria-checked", String(next));
    node.disabled = true;
    try {
      await change(next);
    } catch (error) {
      node.setAttribute("aria-checked", String(!next));
      throw error;
    } finally {
      node.disabled = false;
    }
  };
  return node;
}
// One choice at a time. Arrow keys move, as in any radio group.
function choose(group, options, current, change) {
  const pick = async (node, value) => {
    const before = options.find((o) => o.node.ariaChecked === "true");
    mark(value);
    node.focus();
    try {
      await change(value);
    } catch (error) {
      mark(before?.value);
      throw error;
    }
  };
  const mark = (value) => {
    const chosen = options.some((o) => o.value === value);
    for (const [i, o] of options.entries()) {
      o.node.ariaChecked = String(o.value === value);
      o.node.tabIndex = (chosen ? o.value === value : i === 0) ? 0 : -1;
    }
  };
  for (const { node, value } of options) {
    node.setAttribute("role", "radio");
    node.onclick = () => pick(node, value);
  }
  group.setAttribute("role", "radiogroup");
  group.onkeydown = (event) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[
      event.key
    ];
    if (!step) return;
    const list = options.filter((o) => !o.node.disabled);
    const at = list.findIndex((o) => o.node === document.activeElement);
    if (at < 0) return;
    event.preventDefault();
    const next = list[(at + step + list.length) % list.length];
    next.node.click();
  };
  group.append(...options.map((o) => o.node));
  mark(current);
  return group;
}
const choices = (label, list, current, change) =>
  choose(
    h(".mds", { "aria-label": label }),
    list.map(({ value, title, detail, badge, disabled }) => ({
      value,
      node: h(
        "button.md",
        { disabled },
        h("i"),
        h("span", null, title, detail && h("small", null, detail)),
        badge && h("em", null, badge),
      ),
    })),
    current,
    change,
  );
const segments = (label, list, current, change) =>
  choose(
    h("span.seg", { "aria-label": label }),
    list.map(([value, text]) => ({ value, node: h("button", null, text) })),
    current,
    change,
  );
const tip = (text, kind) => h("p.tip" + (kind ? "." + kind : ""), null, text);
const safe = (text, warn) =>
  h(".safe" + (warn ? ".warn" : ""), null, draw("lock"), h("span", null, text));
const caps = (keys, kind) =>
  h(
    ".caps" + (kind ? "." + kind : ""),
    null,
    ...keys.map((k) => h("b", null, k)),
  );
// Errors cross from the main process with a technical prefix.
const reason = (error) =>
  error.message.replace(/^Error invoking remote method '[^']+': Error: /, "");
