// The developer tools of a browser: Inspect, the Console and the other panels.
// A command is typed only into the Console's own input. Windows tells which
// page a text box belongs to, so a box on a website never qualifies.
const { ready, browsers, keyOf } = require("./browser-pages");
// `show` is the panel's name in the command menu of Chrome, Edge and Brave,
// `edge` how many lines below the first one it stands in Edge.
const panels = {
  console: { names: "console", firefox: "ctrl+shift+k" },
  elements: {
    names:
      "inspect(?: elements?| tool| mode| page)?|inspector|elements?|html|(?:developer|dev) ?tools|devtools",
    show: "Show Elements",
    firefox: "ctrl+shift+c",
  },
  network: {
    names: "networks?(?: requests?| log)?",
    show: "Show Network",
    edge: 2,
    firefox: "ctrl+shift+e",
  },
  sources: { names: "sources?|debugger", show: "Show Sources" },
  performance: {
    names: "performance|profiler",
    show: "Show Performance",
    edge: 1,
    firefox: "shift+f5",
  },
  memory: { names: "memory", show: "Show Memory", edge: 1 },
  application: {
    names: "applications?|(?:local |session |browser )?storage|cookies",
    show: "Show Application",
    firefox: "shift+f9",
  },
  lighthouse: { names: "lighthouse", show: "Show Lighthouse" },
  screenshot: {
    names: "full(?: |-)?(?:page|size) screenshot",
    show: "Capture full size screenshot",
    done: "Saved a picture of the whole page to Downloads.",
  },
};
const opener =
  "(?:open(?: up)?|show(?: me)?|go(?: in)?to|go to|switch to|change(?: it)? to|select|click(?: on)?|bring up)";
const inside =
  "(?: (?:tab|panel|section|window))?(?: (?:in|of|from) (?:the )?(?:inspect(?:or)?(?: element)?|(?:developer|dev) ?tools|devtools|console))?";
const browser =
  "(?: (?:in|on|of|from) (?:the |my |this )?(google chrome|chrome|microsoft edge|edge|brave|mozilla firefox|firefox|browser|page|tab|website|site))?";
const inTools =
  / (?:in|of|from) (?:the )?(?:inspect|developer|dev ?tools|console)/;
const panelOf = (words) =>
  Object.keys(panels).find((id) =>
    RegExp("^(?:" + panels[id].names + ")$").test(words),
  );
const task = (panel, name) => {
  const wanted = keyOf(name);
  return {
    kind: "visit",
    name:
      (wanted ? browsers[wanted].label + " " : "") +
      (panel === "elements" ? "Inspect" : panel),
    ...(wanted && { browser: wanted }),
    url: "",
    page: true,
    tools: { panel },
  };
};
// "Open inspect", "right click and open inspect and go to console", "open the
// console in Edge". A request with more in it is left to the model.
function toolsRequest(input) {
  if (typeof input !== "string" || input.length > 110) return;
  const text = require("./open-request")
    .plain(input)
    .replace(/[,;]/g, " ")
    .replace(/\s+/gu, " ")
    .replace(/^(?:right|write)(?: |-)?click (?:and |then )*/, "")
    .trim();
  const two = RegExp(
    `^(?:${opener} )?(?:the )?(?:inspect(?: element)?|(?:developer|dev) ?tools|devtools)${browser} (?:and |then )+(?:${opener} )?(?:the )?(.+?)${inside}$`,
  ).exec(text);
  if (two) {
    const panel = panelOf(two[2]);
    if (panel) return task(panel, two[1]);
  }
  // The browser may stand first, as in "chrome console".
  const first =
    /^(?:open |show |go to )?(?:the |my )?(google chrome|chrome|microsoft edge|edge|brave|mozilla firefox|firefox) (?:browser )?(.+?)(?: (?:tab|panel))?$/.exec(
      text,
    );
  if (first && first[2] !== "memory" && first[2] !== "performance") {
    const words = first[2].replace(
      /^(?:javascript|js|web|dev(?:eloper)?) (?=console)/,
      "",
    );
    const panel = panelOf(words);
    // "Chrome cookies" are a setting.
    if (panel && words !== "cookies") return task(panel, first[1]);
  }
  const one = RegExp(
    `^(?:${opener} |take )?(?:the |an? )?(.+?)${inside}${browser}$`,
  ).exec(text);
  if (!one) return;
  const words = one[1].replace(
    /^(?:browser|javascript|js|web|dev(?:eloper)?) (?=console$)/,
    "",
  );
  const panel = panelOf(words);
  // "Open network" or "open memory" alone can mean something in Windows.
  if (
    panel &&
    (["console", "screenshot"].includes(panel) ||
      /^(?:inspect|dev)/.test(words) ||
      inTools.test(text))
  )
    return task(panel, one[2]);
}
const same = (a, b) => a.replace(/\s+/g, "") === b.replace(/\s+/g, "");
async function openTools({ tools, browser }, d) {
  const { panel, code } = tools;
  if (code && /[\r\n]/.test(code))
    throw Error("Write the command on one line, with ; between its parts.");
  const front = await ready(browser, d);
  const { label } = browsers[front.browser];
  const firefox = front.browser === "firefox";
  const { show, edge, firefox: keys, done } = panels[panel];
  if (firefox && !keys)
    throw Error("I can't open that part of the developer tools in Firefox.");
  // The tools can be a window of their own, so look at the front each time.
  const now = () => {
    const view = d.front();
    if (view?.browser !== front.browser)
      throw Error("The browser is no longer in front.");
    return view.handle;
  };
  const focus = async (fits = () => true, tries = 24) => {
    for (let i = 0; i < tries; i++) {
      await d.delay(i ? 140 : 200);
      now();
      const tools = (await d.read("tools"))?.tools;
      if (tools && fits(tools)) return tools;
    }
  };
  // This key opens the tools or goes to them. It never closes them.
  await d.chord(firefox ? keys : "ctrl+shift+j", now());
  const isConsole = (at) =>
    at.field && (firefox || at.name === "Console prompt");
  const at = await focus(
    firefox && panel !== "console" ? undefined : isConsole,
  );
  if (!at)
    throw Error(
      "I couldn't confirm that the developer tools opened in " + label + ".",
    );
  if (!firefox && panel !== "console") {
    // Edge lists "Network Console" above "Network", so more than one line of
    // the menu can fit. The panel that is showing afterwards decides.
    const first = (front.browser === "edge" && edge) || 0;
    let shown = false;
    for (const down of new Set([first, 0, 1, 2])) {
      const before = (await focus(undefined, 6))?.id;
      await d.chord("ctrl+shift+p", now());
      const menu = await focus((next) => next.field && next.id !== before, 12);
      if (!menu)
        throw Error("The Console opened, but not the " + panel + " panel.");
      await d.type(show, now());
      await d.delay(450);
      for (let i = 0; i < down; i++) await d.chord("down", now());
      if (!(await focus(undefined, 3)))
        throw Error(
          "The developer tools changed. I stopped before pressing Enter.",
        );
      await d.chord("enter", now());
      if (done) return done;
      shown = !!(await focus(
        ({ tabs }) =>
          [].concat(tabs || []).some((tab) => tab.toLowerCase() === panel),
        10,
      ));
      if (shown) break;
    }
    if (!shown)
      throw Error("I couldn't confirm that the " + panel + " panel opened.");
  }
  const name = panel === "elements" ? "Inspect" : "the " + panel + " panel";
  if (!code) return done || "Opened " + name + " in " + label + ".";
  // Anything left in the Console's input would run together with the command.
  await d.chord("ctrl+a", now());
  await d.chord("delete", now());
  // The last sign closes Firefox's list of suggestions, which takes Enter.
  const text = firefox && !/[;}]\s*$/.test(code) ? code + ";" : code;
  await d.type(text, now());
  await d.delay(200);
  const typed = await focus(undefined, 3);
  if (typed?.id !== at.id)
    throw Error(
      "The Console lost the cursor. I stopped before pressing Enter.",
    );
  if (typed.value?.trim() && !same(typed.value, text)) {
    await d.chord("ctrl+a", now());
    await d.chord("delete", now());
    throw Error(
      "The Console did not take the command as written. Nothing was run.",
    );
  }
  await d.chord("enter", now());
  await d.delay(500);
  return (
    "Ran the command once in the Console of " +
    label +
    ". Read what it printed from the new screenshot."
  );
}
module.exports = { toolsRequest, openTools, panels };
