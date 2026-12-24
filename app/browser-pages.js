// The browser's own pages: settings, extensions, passwords and so on. They
// have another address in each browser and no program or site can open them, so
// Potato types the address into a tab of that browser and checks that it opened.
const browsers = {
  chrome: { label: "Chrome", scheme: "chrome://" },
  edge: { label: "Edge", scheme: "edge://" },
  brave: { label: "Brave", scheme: "brave://" },
  firefox: { label: "Firefox", scheme: "about:" },
};
// What people call the page, then its address in Chrome and Brave, in Edge and
// in Firefox. An entry without its own address uses the one of Chrome.
const setting = (names, chrome, edge, firefox = "preferences") => ({
  names,
  chrome: "settings/" + chrome,
  edge: "settings/" + (edge ?? chrome),
  firefox,
});
const pages = {
  extensions: {
    names:
      "(?:manage |my |installed )?(?:extensions?|add-? ?ons?|plug-?ins?)(?: manager)?",
    chrome: "extensions/",
    firefox: "addons",
    label: "extensions",
  },
  settings: {
    names: "(?:main |browser )?(?:settings?|preferences|options)",
    chrome: "settings/",
    firefox: "preferences",
    label: "settings",
  },
  history: {
    names: "(?:browsing |browser )?history",
    chrome: "history/",
    edge: "history/all",
    // Firefox shows its history in a window of its own.
    keys: { firefox: "ctrl+shift+h" },
  },
  downloads: {
    names: "(?:browser )?downloads?(?: list)?",
    chrome: "downloads/",
    edge: "downloads/all",
    firefox: "downloads",
  },
  bookmarks: {
    names: "(?:bookmarks?|favou?rites)(?: manager)?",
    chrome: "bookmarks/",
    edge: "favorites/",
    keys: { firefox: "ctrl+shift+o" },
  },
  passwords: {
    names:
      "(?:saved |my )*passwords?(?: manager| settings?)?|(?:google )?password manager",
    chrome: "password-manager/passwords",
    edge: "settings/autofill/passwords",
    firefox: "logins",
  },
  flags: {
    names: "flags|experiments|experimental features",
    chrome: "flags/",
    firefox: "config",
  },
  version: {
    names: "version(?: page)?",
    chrome: "version/",
    firefox: "support",
  },
  processes: {
    names: "(?:browser )?task manager|processes",
    keys: { chrome: "shift+esc", edge: "shift+esc", brave: "shift+esc" },
    firefox: "processes",
    label: "task manager",
  },
  shortcuts: {
    names: "(?:extensions? |add-?ons? )(?:keyboard )?shortcuts",
    chrome: "extensions/shortcuts",
    firefox: "addons",
    label: "extension shortcuts",
  },
  gpu: {
    names: "gpu|graphics info(?:rmation)?",
    chrome: "gpu/",
    firefox: "support",
  },
  devices: {
    names: "remote (?:devices?|debugging)|inspect devices",
    chrome: "inspect/#devices",
    firefox: "debugging",
    label: "remote debugging",
  },
  game: {
    names: "(?:dino(?:saur)?|surf|offline) game",
    chrome: "dino/",
    edge: "surf/",
  },
  about: setting(
    "about(?: page)?|help and about|updates?(?: settings?)?",
    "help",
  ),
};
// Parts of the settings, named with or without the word "settings".
const parts = [
  [
    "privacy(?: and security)?|security|cookies?",
    "privacy",
    "privacy",
    "preferences#privacy",
  ],
  [
    "(?:clear |delete )(?:the |my )?(?:browsing data|history|cache|cookies)(?: page| box| window)?|browsing data|cache",
    "clearBrowserData",
    "clearBrowserData",
    "preferences#privacy",
  ],
  [
    "site(?: permissions?| settings?)?|permissions?|site notifications?|notifications?",
    "content",
    "content",
    "preferences#privacy",
  ],
  [
    "appearance|themes?|dark mode|font(?: size)?|fonts|(?:page )?zoom",
    "appearance",
  ],
  [
    "search engines?|default search(?: engine)?",
    "search",
    "searchEngines",
    "preferences#search",
  ],
  ["default browser", "defaultBrowser"],
  [
    "(?:on )?start-? ?up|home ?page|start page",
    "onStartup",
    "startHomeNTP",
    "preferences#home",
  ],
  ["languages?|translate|translation|spell ?check", "languages"],
  ["download(?:s)?(?: location| folder)?", "downloads"],
  ["accessibility", "accessibility"],
  ["system", "system"],
  ["performance|memory saver", "performance", "system"],
  ["reset", "reset"],
  ["autofill|auto fill", "autofill", "autofill", "preferences#privacy"],
  [
    "payments?(?: methods?)?|cards?",
    "payments",
    "autofill/paymentMethods",
    "preferences#privacy",
  ],
  [
    "address(?:es)?",
    "addresses",
    "autofill/personalInfo",
    "preferences#privacy",
  ],
  [
    "sync|profiles?|google account|you and google",
    "syncSetup",
    "profiles",
    "preferences#sync",
  ],
].map(([names, ...rest]) => ({ names, ...setting(names, ...rest) }));
const named =
  "(google chrome|chrome|microsoft edge|edge|brave|mozilla firefox|firefox)(?: browser)?";
const which =
  "(?:(?:the |my |this |your )?(?:" + named + "|web browser|browser))";
const go =
  "(?:open(?: up)?|show(?: me)?|go(?: in)?to|go to|take me to|bring up|pull up|visit|launch|start|navigate to|click(?: on)?|select)";
const kind = "(?: page| tab| section| menu| option| screen| window)?";
const keyOf = (name) =>
  name && Object.keys(browsers).find((b) => name.split(" ").includes(b));
// The page that these words name, such as "privacy settings".
function pageOf(words) {
  const text = words.replace(/^(?:the |my |its |all )+/, "").trim();
  const is = (names) => RegExp("^(?:" + names + ")" + kind + "$").test(text);
  for (const [id, page] of Object.entries(pages))
    if (is(page.names)) return { id, ...page };
  const part =
    /^(.+?) (?:settings?|preferences|options)$/.exec(text)?.[1] ||
    /^settings? (?:for |of |to change |about )?(?:the |my )?(.+)$/.exec(
      text,
    )?.[1];
  for (const page of parts)
    if (RegExp("^(?:" + page.names + ")$").test(part || text))
      return { id: "part", label: text, ...page };
  // Anything else named a setting is looked up in the settings themselves.
  // "Gmail settings in Chrome" are Gmail's, on its own page.
  const site = require("./open-request").siteNames.some((name) =>
    (" " + part + " ").includes(" " + name + " "),
  );
  if (
    part &&
    !site &&
    part.length <= 40 &&
    /^[\p{L}\p{M}\p{N} -]+$/u.test(part)
  )
    return { id: "part", label: text, find: part };
}
function innerURL(page, browser) {
  const { scheme } = browsers[browser];
  if (page.find)
    return browser === "firefox"
      ? "about:preferences"
      : scheme + "settings/?search=" + encodeURIComponent(page.find);
  if (browser === "firefox")
    return page.firefox ? scheme + page.firefox : undefined;
  const at = (browser === "edge" && page.edge) || page.chrome;
  return at && scheme + at;
}
// "Open extensions in Chrome", "Edge settings", "open Chrome and go to
// settings". Without a browser's name it is the one that is in front.
function browserPage(input) {
  if (typeof input !== "string" || input.length > 110) return;
  const text = require("./open-request")
    .plain(input)
    .replace(/[’']s\b/g, "")
    .replace(/&/g, "and")
    .replace(
      /(?: ko)? (?:kholo|khol ?(?:do|de|lo)|open karo|open kar ?(?:do|de)|dikhao|खोलो|खोल ?दो)$/u,
      "",
    )
    .replace(/\s+/gu, " ");
  const said =
    text !== require("./open-request").plain(input).replace(/\s+/gu, " ");
  const both = RegExp(
    `^${go} ${which}(?: and then| and| then| aur|,)+ (?:${go} )?(?:in |to |on )?(.+)$`,
    "u",
  ).exec(text);
  const after = RegExp(
    `^(${go} )?(.+?) (?:in|on|of|from|for|inside|mein|me) ${which}$`,
    "u",
  ).exec(text);
  const before = RegExp(
    `^(${go} )?${which}(?: ka| ke| ki| mein| me)? (.+)$`,
    "u",
  ).exec(text);
  for (const [match, asked, words, name] of [
    [both, true, both?.[2], both?.[1]],
    [after, after?.[1], after?.[2], after?.[3]],
    [before, before?.[1], before?.[3], before?.[2]],
  ]) {
    if (!match || !words) continue;
    // "Clear browsing data in Edge" asks for more than opening a page.
    if (
      /^(?:clear|delete) /.test(words) &&
      !/ (?:page|box|window)$/.test(words)
    )
      continue;
    const page = pageOf(words);
    // Without "open", only the page's name itself may stand there.
    if (!page || !(asked || said || page.id !== "part")) continue;
    const browser = keyOf(name);
    return {
      kind: "visit",
      name:
        (browser ? browsers[browser].label + " " : "") +
        (page.label || page.id),
      ...(browser && { browser }),
      url: innerURL(page, browser || "chrome") || "",
      page: true,
      inner: page,
    };
  }
}
// The browser that was named, or the one in front, brought forward if needed.
async function ready(browser, d) {
  const right = (now) => now && (!browser || now.browser === browser);
  let front = await d.front();
  if (!right(front)) {
    const found = await d.bring(browser);
    front = found && (await d.front());
    if (!right(front))
      throw Error("I couldn't bring the browser to the front.");
  }
  return front;
}
// Types the address into a tab of that browser. `d` holds the desktop: every
// key goes to the window that was checked, and only into its address bar.
async function openInner({ inner, browser }, d) {
  const front = await ready(browser, d);
  const { label } = browsers[front.browser] || {};
  if (!label) throw Error("I don't know the pages of this browser.");
  const name = label + " " + (inner.label || inner.id);
  const url = innerURL(inner, front.browser);
  if (!url) {
    const keys = inner.keys?.[front.browser];
    if (!keys) throw Error(label + " has no such page.");
    await d.chord(keys, front.handle);
    return "Opened " + name + ".";
  }
  await d.chord(d.empty(d.title()) ? "ctrl+l" : "ctrl+t", front.handle);
  let address;
  for (let i = 0; i < 10 && !address; i++) {
    await d.delay(i ? 130 : 90);
    if (i === 4) await d.chord("ctrl+l", front.handle);
    address = (await d.read("address"))?.address;
  }
  if (!address)
    throw Error("I couldn't reach the address bar of " + label + ".");
  const title = d.title();
  await d.type(url, front.handle);
  await d.delay(70);
  if ((await d.read("address"))?.address !== address)
    throw Error("The address bar changed. I stopped before pressing Enter.");
  // The browser may have added the rest of a page that was open before.
  await d.chord("delete", front.handle);
  await d.chord("enter", front.handle);
  for (let i = 0; i < 40; i++) {
    await d.delay(125);
    const now = d.title();
    if (now && now !== title && !d.empty(now)) return "Opened " + name + ".";
  }
  throw Error("I typed the address, but " + name + " did not open.");
}
module.exports = {
  browserPage,
  browsers,
  innerURL,
  keyOf,
  openInner,
  pageOf,
  ready,
};
