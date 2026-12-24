// The keyboard shortcuts of common Windows apps. The same words can need other
// keys in another app: a private window is Ctrl+Shift+N in Chrome and
// Ctrl+Shift+P in Firefox. Nothing here sends, deletes or closes anything.
const { plain } = require("./open-request");
const programs = {
  chrome: ["Chrome", "chrome.exe"],
  edge: ["Edge", "msedge.exe"],
  brave: ["Brave", "brave.exe"],
  firefox: ["Firefox", "firefox.exe"],
  vscode: ["VS Code", "code.exe", "cursor.exe"],
  androidstudio: ["Android Studio", "studio64.exe"],
  word: ["Word", "winword.exe"],
  excel: ["Excel", "excel.exe"],
  powerpoint: ["PowerPoint", "powerpnt.exe"],
  outlook: ["Outlook", "olk.exe", "outlook.exe"],
  files: ["File Explorer", "explorer.exe"],
  notepad: ["Notepad", "notepad.exe"],
  terminal: [
    "Terminal",
    "windowsterminal.exe",
    "cmd.exe",
    "powershell.exe",
    "conhost.exe",
  ],
  whatsapp: ["WhatsApp", "whatsapp.exe", "whatsapp.root.exe"],
  teams: ["Teams", "ms-teams.exe", "teams.exe"],
  zoom: ["Zoom", "zoom.exe"],
  discord: ["Discord", "discord.exe"],
  spotify: ["Spotify", "spotify.exe"],
  vlc: ["VLC", "vlc.exe"],
};
const spokenNames = {
  "google chrome": "chrome",
  "microsoft edge": "edge",
  "mozilla firefox": "firefox",
  "vs code": "vscode",
  "visual studio code": "vscode",
  cursor: "vscode",
  "android studio": "androidstudio",
  "microsoft word": "word",
  "microsoft excel": "excel",
  "power point": "powerpoint",
  "file explorer": "files",
  explorer: "files",
};
const browsers = ["chrome", "edge", "brave", "firefox"];
const office = ["word", "excel", "powerpoint"];
const all = (apps, keys) => Object.fromEntries(apps.map((a) => [a, keys]));
// Words, then the keys in each app. `any` is every app, `windows` is Windows
// itself, and `youtube` goes to the player of an open YouTube window. `find`
// may bring a suitable window forward without its name being said.
const table = [
  // Browsers
  [
    "history|browsing history|browser history",
    { ...all(browsers, "ctrl+h"), find: 1 },
  ],
  [
    "browser downloads|downloads page|downloads tab|downloaded files page",
    { ...all(browsers, "ctrl+j"), find: 1 },
  ],
  [
    "incognito|incognito mode|incognito window|incognito tab|private window|private tab|private browsing|inprivate window|new incognito window|new incognito tab|new private window|new inprivate window",
    { ...all(browsers, "ctrl+shift+n"), firefox: "ctrl+shift+p", find: 1 },
  ],
  [
    "bookmarks|all bookmarks|bookmark manager|bookmarks manager|favorites|favourites",
    { ...all(browsers, "ctrl+shift+o"), find: 1 },
  ],
  [
    "bookmark this|bookmark this page|bookmark the page|bookmark this tab|add this to bookmarks|add this page to bookmarks|save this page to bookmarks",
    all(browsers, "ctrl+d"),
  ],
  [
    "bookmarks bar|bookmark bar|favorites bar|show bookmarks bar|hide bookmarks bar|toggle bookmarks bar",
    all(browsers, "ctrl+shift+b"),
  ],
  [
    "developer tools|dev tools|devtools|inspect|inspect page|inspect this page",
    all(browsers, "f12"),
  ],
  [
    "page source|view source|view page source|source code of this page",
    all(browsers, "ctrl+u"),
  ],
  [
    "hard refresh|hard reload|refresh without cache|reload without cache",
    all(browsers, "ctrl+shift+r"),
  ],
  ["new browser window", { ...all(browsers, "ctrl+n"), find: 1 }],
  [
    "new window|another window|open a new window",
    { ...all([...browsers, "files"], "ctrl+n"), vscode: "ctrl+shift+n" },
  ],
  ["stop loading|stop loading the page|stop the page", all(browsers, "esc")],
  [
    "browser task manager",
    { chrome: "shift+esc", edge: "shift+esc", brave: "shift+esc" },
  ],
  [
    "full page screenshot|full page capture",
    { edge: "ctrl+shift+s", firefox: "ctrl+shift+s" },
  ],
  [
    "duplicate tab|duplicate this tab|duplicate the tab",
    { ...all(browsers, "ctrl+l alt+enter"), edge: "ctrl+shift+k" },
  ],
  [
    "search tabs|search my tabs|search open tabs|find a tab",
    { chrome: "ctrl+shift+a", edge: "ctrl+shift+a", brave: "ctrl+shift+a" },
  ],
  [
    "mute tab|mute this tab|unmute this tab|toggle tab sound",
    { edge: "ctrl+m", firefox: "ctrl+m" },
  ],
  [
    "reading mode|reader mode|reading view|reader view|immersive reader",
    { edge: "f9", firefox: "ctrl+alt+r" },
  ],
  ["read aloud|read this page aloud|read this aloud", { edge: "ctrl+shift+u" }],
  [
    "web capture|capture this page|screenshot this page",
    { edge: "ctrl+shift+s", firefox: "ctrl+shift+s" },
  ],
  ["add-ons|addons|add ons|extensions page", { firefox: "ctrl+shift+a" }],
  [
    "clear browsing data page|clear browsing data window|clear browsing data box",
    { ...all(browsers, "ctrl+shift+delete"), find: 1 },
  ],
  // YouTube
  [
    "full screen the video|make the video full screen|video full screen|full screen video|fullscreen video|video in full screen|full screen youtube|youtube full screen|exit full screen video",
    { youtube: "f", vlc: "f" },
  ],
  ["theater mode|theatre mode|cinema mode", { youtube: "t" }],
  ["mini player|miniplayer|toggle mini player", { youtube: "i" }],
  [
    "captions|subtitles|toggle captions|toggle subtitles|captions on or off|subtitles on or off",
    { youtube: "c", vlc: "v" },
  ],
  [
    "next video|play next video|play the next video|skip to next video",
    { youtube: "shift+n", vlc: "n" },
  ],
  [
    "skip forward|skip ahead|forward the video|fast forward|skip 10 seconds|skip ten seconds|forward 10 seconds|go forward 10 seconds",
    { youtube: "l", vlc: "alt+right" },
  ],
  [
    "skip back|rewind|rewind the video|go back 10 seconds|go back ten seconds|rewind 10 seconds|back 10 seconds",
    { youtube: "j", vlc: "alt+left" },
  ],
  [
    "restart the video|restart video|play the video from the start|video from the beginning",
    { youtube: "0" },
  ],
  [
    "speed up the video|increase video speed|increase playback speed|play faster|video faster",
    { youtube: "shift+." },
  ],
  [
    "slow down the video|decrease video speed|decrease playback speed|play slower|video slower",
    { youtube: "shift+," },
  ],
  // Music
  [
    "next song|next track|skip song|skip this song|play next song|play the next song",
    { spotify: "ctrl+right", find: 1 },
  ],
  [
    "previous song|previous track|last song|play previous song|play the previous song",
    { spotify: "ctrl+left", find: 1 },
  ],
  ["shuffle|toggle shuffle|shuffle songs", { spotify: "ctrl+s", find: 1 }],
  [
    "repeat song|toggle repeat|repeat this song",
    { spotify: "ctrl+r", find: 1 },
  ],
  // Code
  [
    "command palette|commands list",
    {
      vscode: "ctrl+shift+p",
      edge: "ctrl+shift+space",
      terminal: "ctrl+shift+p",
    },
  ],
  [
    "integrated terminal|terminal panel|toggle terminal|terminal in the editor|editor terminal",
    { vscode: "ctrl+`", androidstudio: "alt+f12" },
  ],
  [
    "go to file|find file|quick open|search files by name",
    { vscode: "ctrl+p", androidstudio: "ctrl+shift+n" },
  ],
  [
    "go to line|jump to line",
    { vscode: "ctrl+g", androidstudio: "ctrl+g", notepad: "ctrl+g" },
  ],
  [
    "find in files|search in files|search all files|search in all files|search the project|search in project",
    { vscode: "ctrl+shift+f", androidstudio: "ctrl+shift+f" },
  ],
  [
    "sidebar|side bar|toggle sidebar|show sidebar|hide sidebar",
    { vscode: "ctrl+b", androidstudio: "alt+1", firefox: "ctrl+b" },
  ],
  ["extensions|extensions panel", { vscode: "ctrl+shift+x" }],
  [
    "source control|git panel",
    { vscode: "ctrl+shift+g", androidstudio: "alt+9" },
  ],
  [
    "problems|problems panel",
    { vscode: "ctrl+shift+m", androidstudio: "alt+6" },
  ],
  [
    "format code|format the code|format document|format this file|format my code",
    { vscode: "shift+alt+f", androidstudio: "ctrl+alt+l" },
  ],
  [
    "comment this line|comment line|comment this|uncomment this line|comment the code",
    { vscode: "ctrl+/", androidstudio: "ctrl+/" },
  ],
  ["split editor|split the editor", { vscode: "ctrl+\\" }],
  ["word wrap|toggle word wrap|wrap lines", { vscode: "alt+z" }],
  [
    "build project|build the project|make project",
    { androidstudio: "ctrl+f9" },
  ],
  // Word, Excel and PowerPoint
  [
    "align center|center align|center the text|center this|centre the text|centre this",
    { word: "ctrl+e", powerpoint: "ctrl+e" },
  ],
  ["align left|left align", { word: "ctrl+l", powerpoint: "ctrl+l" }],
  ["align right|right align", { word: "ctrl+r", powerpoint: "ctrl+r" }],
  [
    "justify|justify the text|justify text",
    { word: "ctrl+j", powerpoint: "ctrl+j" },
  ],
  [
    "heading 1|heading one|make this a heading|make it a heading",
    { word: "ctrl+alt+1" },
  ],
  ["heading 2|heading two", { word: "ctrl+alt+2" }],
  ["heading 3|heading three", { word: "ctrl+alt+3" }],
  [
    "bullet list|bullet points|add bullets|make bullet points",
    { word: "ctrl+shift+l" },
  ],
  ["double spacing|double line spacing", { word: "ctrl+2" }],
  ["single spacing|single line spacing", { word: "ctrl+1" }],
  [
    "page break|insert page break|add a page break|insert a page break",
    { word: "ctrl+enter" },
  ],
  ["word count", { word: "ctrl+shift+g" }],
  [
    "increase font size|bigger text|make the text bigger",
    all(["word", "powerpoint"], "ctrl+shift+."),
  ],
  [
    "decrease font size|smaller text|make the text smaller",
    all(["word", "powerpoint"], "ctrl+shift+,"),
  ],
  [
    "add link|insert link|insert a link|add a link",
    all([...office, "outlook"], "ctrl+k"),
  ],
  [
    "new sheet|add sheet|add a sheet|insert sheet|insert a new sheet|add a new sheet",
    { excel: "shift+f11" },
  ],
  ["next sheet", { excel: "ctrl+pagedown" }],
  ["previous sheet", { excel: "ctrl+pageup" }],
  [
    "auto sum|autosum|sum this|sum these cells|add up these cells",
    { excel: "alt+=" },
  ],
  ["insert today's date|today's date|insert the date", { excel: "ctrl+;" }],
  [
    "filter|add filter|add a filter|toggle filter|filter the table",
    { excel: "ctrl+shift+l" },
  ],
  [
    "make a table|make this a table|format as table|create a table",
    { excel: "ctrl+t" },
  ],
  ["edit cell|edit this cell", { excel: "f2" }],
  [
    "select column|select this column|select the column",
    { excel: "ctrl+space" },
  ],
  ["select row|select this row|select the row", { excel: "shift+space" }],
  [
    "percent format|format as percent|format as percentage",
    { excel: "ctrl+shift+5" },
  ],
  ["currency format|format as currency", { excel: "ctrl+shift+4" }],
  [
    "make a chart|create a chart|insert a chart|insert chart",
    { excel: "alt+f1" },
  ],
  [
    "slideshow|slide show|the slideshow|the presentation|presentation mode|start slideshow|present from the beginning|present from start",
    { powerpoint: "f5" },
  ],
  [
    "present from this slide|slideshow from this slide|slideshow from here|present from here",
    { powerpoint: "shift+f5" },
  ],
  [
    "new slide|add slide|add a slide|add a new slide|insert slide|insert a new slide",
    { powerpoint: "ctrl+m" },
  ],
  ["duplicate slide|duplicate this slide", { powerpoint: "ctrl+d" }],
  // Mail, chats and calls
  [
    "new mail|new email|compose mail|compose email|write a new mail|write a new email",
    { outlook: "ctrl+n" },
  ],
  ["new chat|start a new chat", { whatsapp: "ctrl+n", teams: "ctrl+n" }],
  [
    "toggle my microphone|toggle my mic|toggle microphone|toggle mic",
    { teams: "ctrl+shift+m", zoom: "alt+a", discord: "ctrl+shift+m", find: 1 },
  ],
  [
    "toggle my camera|toggle my video|toggle camera",
    { teams: "ctrl+shift+o", zoom: "alt+v", find: 1 },
  ],
  [
    "raise my hand|raise hand|lower my hand|lower hand",
    { teams: "ctrl+shift+k", zoom: "alt+y", find: 1 },
  ],
  [
    "search chats|search messages|find a chat",
    { whatsapp: "ctrl+f", teams: "ctrl+e", discord: "ctrl+k" },
  ],
  // Files and Notepad
  [
    "new folder|create a folder|create a new folder|make a new folder|create new folder|make a folder",
    { files: "ctrl+shift+n" },
  ],
  [
    "rename|rename this|rename this file|rename file|rename the file|rename this folder",
    { files: "f2" },
  ],
  [
    "properties|file properties|properties of this file",
    { files: "alt+enter" },
  ],
  [
    "parent folder|go up a folder|up one folder|folder above",
    { files: "alt+up" },
  ],
  [
    "preview pane|toggle preview pane|show preview pane|hide preview pane",
    { files: "alt+p" },
  ],
  [
    "insert date and time|insert the time|date and time stamp",
    { notepad: "f5" },
  ],
  // The same in most apps
  [
    "full screen|fullscreen|exit full screen|exit fullscreen|full screen mode|make it full screen|go full screen",
    { ...all([...browsers, "vscode", "files", "terminal"], "f11"), vlc: "f" },
  ],
  [
    "save as",
    {
      word: "f12",
      excel: "f12",
      powerpoint: "f12",
      vscode: "ctrl+shift+s",
      notepad: "ctrl+shift+s",
    },
  ],
  [
    "save|save it|save this|save file|save the file|save this file|save my work|save the document|save this document",
    all([...office, "vscode", "androidstudio", "notepad"], "ctrl+s"),
  ],
  [
    "save this page|save the page|save this web page|save this webpage",
    all(browsers, "ctrl+s"),
  ],
  [
    "print|print this|print this page|print the page|print page|print the document|print this document",
    all([...browsers, ...office, "notepad", "outlook"], "ctrl+p"),
  ],
  [
    "replace|find and replace",
    {
      ...all([...office, "notepad", "vscode"], "ctrl+h"),
      androidstudio: "ctrl+r",
    },
  ],
  [
    "new file|new document|blank document|new workbook|new presentation|create a new file|create a new document",
    { ...all([...office, "vscode"], "ctrl+n"), notepad: "ctrl+n" },
  ],
  [
    "cut|cut this|cut it|cut the selection|cut selected text",
    { any: "ctrl+x" },
  ],
  // Ctrl+C would stop the program that runs in a terminal.
  [
    "copy|copy this|copy it|copy that",
    { any: "ctrl+c", terminal: "ctrl+shift+c" },
  ],
  [
    "paste|paste it|paste this|paste here|paste it here",
    { any: "ctrl+v", terminal: "ctrl+shift+v" },
  ],
  [
    "paste as plain text|paste without formatting|paste plain text",
    { any: "ctrl+shift+v" },
  ],
  ["redo|redo it|redo that", { any: "ctrl+y", androidstudio: "ctrl+shift+z" }],
  // Windows itself
  ["clipboard history|my clipboard|clipboard", { windows: "meta+v" }],
  [
    "emoji panel|emojis|emoji|emoji keyboard|emoji picker",
    { windows: "meta+." },
  ],
  ["quick settings|action center|control center", { windows: "meta+a" }],
  [
    "notification center|notifications|my notifications|notification panel",
    { windows: "meta+n" },
  ],
  ["task view|all open windows|all windows", { windows: "meta+tab" }],
  ["start menu|windows menu", { windows: "meta" }],
  ["windows search|search bar|search box of windows", { windows: "meta+s" }],
  ["run box|run dialog|run window", { windows: "meta+r" }],
  ["widgets", { windows: "meta+w" }],
  ["voice typing|windows dictation", { windows: "meta+h" }],
  [
    "projector options|project screen|second screen options|cast options",
    { windows: "meta+p" },
  ],
  [
    "new desktop|new virtual desktop|create a new desktop",
    { windows: "meta+ctrl+d" },
  ],
  ["next desktop|desktop on the right", { windows: "meta+ctrl+right" }],
  ["previous desktop|desktop on the left", { windows: "meta+ctrl+left" }],
  [
    "snip|snip the screen|screenshot of an area|screenshot of a part|partial screenshot",
    { windows: "meta+shift+s" },
  ],
];
const phrases = new Map();
table.forEach(([words, keys], i) => {
  for (const words_ of words.split("|")) phrases.set(words_, i);
});
const names = [...Object.keys(programs), ...Object.keys(spokenNames)]
  .sort((a, b) => b.length - a.length)
  .join("|");
const scope = new RegExp(
  "^(.+?) (?:in|on|of|using|mein|me|में) (?:the |my )?(" +
    names +
    "|youtube)(?: browser| app)?$",
  "u",
);
const front = new RegExp("^(" + names + "|youtube)(?:['’]s)? (.+)$", "u");
const verbs =
  /^(?:open(?: up)?|show(?: me)?|go to|start|do|use|press|enter|turn on|bring up|give me|insert|make|create) (?:(?:the|a|an|my) )?/u;
const hindi =
  /(?: ko)? (?:kholo|khol ?(?:do|de)|dikhao|dikha ?do|karo|kar ?(?:do|de)|open karo|खोलो|खोल ?दो|दिखाओ|करो|कर ?दो)$/u;
const keyOf = (name) =>
  Object.hasOwn(spokenNames, name) ? spokenNames[name] : name;
function keysRequest(input, platform = process.platform) {
  if (platform !== "win32" || typeof input !== "string" || input.length > 120)
    return;
  const text = plain(input);
  const find = (words, app) => {
    for (const each of [
      words,
      words.replace(/^(?:the|a|an|my) /, ""),
      words.replace(verbs, ""),
      words.replace(hindi, ""),
    ])
      if (phrases.has(each)) {
        const id = phrases.get(each);
        // An app that was named has to have this shortcut.
        if (app && !table[id][1][app] && !table[id][1].any) return;
        return { kind: "keys", id, name: each, ...(app && { app }) };
      }
    // "Downloads" alone is a folder, and "settings" alone is Windows Settings.
    if (
      app &&
      browsers.includes(app) &&
      /^(?:open |show )?(?:my )?downloads$/.test(words)
    )
      return {
        kind: "keys",
        id: phrases.get("browser downloads"),
        name: "downloads",
        app,
      };
  };
  const whole = find(text);
  if (whole) return whole;
  const inside = scope.exec(text);
  if (inside) return find(inside[1], keyOf(inside[2]));
  const verb = /^(?:open|show(?: me)?) (?:the |my )?/.exec(text)?.[0] || "";
  const owned = front.exec(text.slice(verb.length));
  if (owned) return find(owned[2], keyOf(owned[1]));
}
const programOf = (id) => {
  const file = String(id || "").toLowerCase();
  return Object.keys(programs).find((name) =>
    programs[name].slice(1).includes(file),
  );
};
// Where the keys go: the app in front when it has them, else a window that was
// named or clearly meant. `windows` is front to back, with exe and title.
function keysTarget(task, current, windows, isYouTube) {
  const keys = table[task.id][1];
  if (keys.windows) return { keys: keys.windows };
  const player = (win) =>
    keys.youtube &&
    browsers.includes(programOf(win?.app)) &&
    isYouTube(win.title);
  if (task.app === "youtube" || (!task.app && player(current))) {
    const win = player(current) ? current : windows.find(player);
    return win && { keys: keys.youtube, win, player: true };
  }
  const here = programOf(current?.app);
  const fits = (name) =>
    name &&
    (task.app ? name === task.app : true) &&
    (keys[name] || (task.app && keys.any));
  if (fits(here)) return { keys: keys[here] || keys.any, win: current };
  if (!task.app && keys.any) return current && { keys: keys.any, win: current };
  if (!task.app && keys.youtube) {
    const win = windows.find(player);
    if (win) return { keys: keys.youtube, win, player: true };
  }
  if (!task.app && !keys.find) return;
  const win = windows.find((w) => fits(programOf(w.app)));
  if (win) {
    const name = programOf(win.app);
    return { keys: keys[name] || keys.any, win };
  }
}
const codes = {
  ctrl: 17,
  shift: 16,
  alt: 18,
  meta: 91,
  enter: 13,
  esc: 27,
  tab: 9,
  space: 32,
  delete: 46,
  left: 37,
  up: 38,
  right: 39,
  down: 40,
  pageup: 33,
  pagedown: 34,
  ";": 186,
  "=": 187,
  ",": 188,
  "-": 189,
  ".": 190,
  "/": 191,
  "`": 192,
  "[": 219,
  "\\": 220,
  "]": 221,
};
// "ctrl+l alt+enter" → one list of key codes for each chord.
const chords = (keys) =>
  keys.split(" ").map((chord) =>
    chord.split("+").map((key) => {
      const code = /^f\d{1,2}$/.test(key)
        ? 111 + +key.slice(1)
        : /^[a-z0-9]$/.test(key)
          ? key.toUpperCase().charCodeAt(0)
          : codes[key];
      if (!code) throw Error("Unknown key " + key);
      return code;
    }),
  );
const label = (name) =>
  Object.hasOwn(programs, name) ? programs[name][0] : "";
module.exports = { keysRequest, keysTarget, chords, programOf, label, table };
