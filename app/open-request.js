// "Can you open YouTube for me?" goes straight to YouTube. Only a request whose
// every word is understood is handled here. Anything else is left to the AI.
const { local } = require("./commands");
const sites = {
  youtube: ["YouTube", "https://www.youtube.com/"],
  "youtube music": ["YouTube Music", "https://music.youtube.com/"],
  google: ["Google", "https://www.google.com/"],
  gmail: ["Gmail", "https://mail.google.com/"],
  "google maps": ["Google Maps", "https://maps.google.com/"],
  "google drive": ["Google Drive", "https://drive.google.com/"],
  "google docs": ["Google Docs", "https://docs.google.com/"],
  "google sheets": ["Google Sheets", "https://sheets.google.com/"],
  "google slides": ["Google Slides", "https://slides.google.com/"],
  "google calendar": ["Google Calendar", "https://calendar.google.com/"],
  "google meet": ["Google Meet", "https://meet.google.com/"],
  "google photos": ["Google Photos", "https://photos.google.com/"],
  "google translate": ["Google Translate", "https://translate.google.com/"],
  "google news": ["Google News", "https://news.google.com/"],
  "google classroom": ["Google Classroom", "https://classroom.google.com/"],
  "ai studio": ["Google AI Studio", "https://aistudio.google.com/"],
  gemini: ["Gemini", "https://gemini.google.com/"],
  chatgpt: ["ChatGPT", "https://chatgpt.com/"],
  claude: ["Claude", "https://claude.ai/"],
  perplexity: ["Perplexity", "https://www.perplexity.ai/"],
  whatsapp: ["WhatsApp Web", "https://web.whatsapp.com/"],
  telegram: ["Telegram Web", "https://web.telegram.org/"],
  instagram: ["Instagram", "https://www.instagram.com/"],
  facebook: ["Facebook", "https://www.facebook.com/"],
  messenger: ["Messenger", "https://www.messenger.com/"],
  x: ["X", "https://x.com/"],
  threads: ["Threads", "https://www.threads.net/"],
  snapchat: ["Snapchat", "https://web.snapchat.com/"],
  reddit: ["Reddit", "https://www.reddit.com/"],
  pinterest: ["Pinterest", "https://www.pinterest.com/"],
  linkedin: ["LinkedIn", "https://www.linkedin.com/"],
  discord: ["Discord", "https://discord.com/app"],
  slack: ["Slack", "https://app.slack.com/"],
  teams: ["Microsoft Teams", "https://teams.microsoft.com/"],
  zoom: ["Zoom", "https://app.zoom.us/"],
  netflix: ["Netflix", "https://www.netflix.com/"],
  "prime video": ["Prime Video", "https://www.primevideo.com/"],
  hotstar: ["JioHotstar", "https://www.hotstar.com/"],
  spotify: ["Spotify", "https://open.spotify.com/"],
  twitch: ["Twitch", "https://www.twitch.tv/"],
  amazon: ["Amazon", "https://www.amazon.in/"],
  flipkart: ["Flipkart", "https://www.flipkart.com/"],
  myntra: ["Myntra", "https://www.myntra.com/"],
  meesho: ["Meesho", "https://www.meesho.com/"],
  swiggy: ["Swiggy", "https://www.swiggy.com/"],
  zomato: ["Zomato", "https://www.zomato.com/"],
  bookmyshow: ["BookMyShow", "https://in.bookmyshow.com/"],
  outlier: ["Outlier", "https://app.outlier.ai/"],
  irctc: ["IRCTC", "https://www.irctc.co.in/"],
  wikipedia: ["Wikipedia", "https://www.wikipedia.org/"],
  github: ["GitHub", "https://github.com/"],
  "stack overflow": ["Stack Overflow", "https://stackoverflow.com/"],
  leetcode: ["LeetCode", "https://leetcode.com/"],
  notion: ["Notion", "https://www.notion.so/"],
  "google vids": ["Google Vids", "https://docs.google.com/videos/"],
  "vids.new": ["Google Vids", "https://vids.new/"],
  capcut: ["CapCut", "https://www.capcut.com/editor"],
  "adobe express": ["Adobe Express", "https://new.express.adobe.com/"],
  canva: ["Canva", "https://www.canva.com/"],
  figma: ["Figma", "https://www.figma.com/"],
  "hugging face": ["Hugging Face", "https://huggingface.co/"],
  outlook: ["Outlook", "https://outlook.live.com/"],
};
const nicknames = {
  "you tube": "youtube",
  yt: "youtube",
  यूट्यूब: "youtube",
  "yt music": "youtube music",
  गूगल: "google",
  जीमेल: "gmail",
  "g mail": "gmail",
  vids: "google vids",
  "vids new": "vids.new",
  "new google vids": "vids.new",
  "google mail": "gmail",
  email: "gmail",
  emails: "gmail",
  inbox: "gmail",
  maps: "google maps",
  drive: "google drive",
  docs: "google docs",
  sheets: "google sheets",
  slides: "google slides",
  meet: "google meet",
  "google ai studio": "ai studio",
  "chat gpt": "chatgpt",
  "whatsapp web": "whatsapp",
  "whats app": "whatsapp",
  "whats app web": "whatsapp",
  व्हाट्सएप: "whatsapp",
  "telegram web": "telegram",
  insta: "instagram",
  इंस्टाग्राम: "instagram",
  fb: "facebook",
  फेसबुक: "facebook",
  twitter: "x",
  "linked in": "linkedin",
  "amazon prime": "prime video",
  "amazon prime video": "prime video",
  "jio hotstar": "hotstar",
  jiohotstar: "hotstar",
  "disney hotstar": "hotstar",
  "spotify web": "spotify",
  "book my show": "bookmyshow",
  "bookmy show": "bookmyshow",
  "outlier ai": "outlier",
  "git hub": "github",
  stackoverflow: "stack overflow",
  "leet code": "leetcode",
  huggingface: "hugging face",
};
// Pages of Windows Settings, which open by name.
const pages = {
  bluetooth: "bluetooth",
  "wi-fi": "network-wifi",
  wifi: "network-wifi",
  "wi fi": "network-wifi",
  network: "network-status",
  internet: "network-status",
  hotspot: "network-mobilehotspot",
  "mobile hotspot": "network-mobilehotspot",
  vpn: "network-vpn",
  "airplane mode": "network-airplanemode",
  display: "display",
  screen: "display",
  brightness: "display",
  "night light": "nightlight",
  sound: "sound",
  volume: "sound",
  audio: "sound",
  notification: "notifications",
  notifications: "notifications",
  battery: "batterysaver",
  power: "powersleep",
  "power and sleep": "powersleep",
  storage: "storagesense",
  mouse: "mousetouchpad",
  touchpad: "devices-touchpad",
  keyboard: "typing",
  printer: "printers",
  printers: "printers",
  camera: "privacy-webcam",
  microphone: "privacy-microphone",
  mic: "privacy-microphone",
  privacy: "privacy",
  wallpaper: "personalization-background",
  background: "personalization-background",
  theme: "themes",
  themes: "themes",
  personalization: "personalization",
  "lock screen": "lockscreen",
  taskbar: "taskbar",
  "windows update": "windowsupdate",
  update: "windowsupdate",
  apps: "appsfeatures",
  "installed apps": "appsfeatures",
  "default apps": "defaultapps",
  startup: "startupapps",
  "startup apps": "startupapps",
  "date and time": "dateandtime",
  time: "dateandtime",
  language: "regionlanguage",
  account: "yourinfo",
  accounts: "yourinfo",
};
const own = (table, key) =>
  Object.hasOwn(table, key) ? table[key] : undefined;
const lead =
  /^(?:(?:hey |hi |ok |okay )?potato|hey|hi|hello|please|kindly|just|now|so|ok|okay|bhai|zara|ab|(?:can|could|would|will) you|i (?:want|need|would like|wanna)(?: you)?(?: to)?|i['’]d like(?: you)? to|let['’]?s|go ahead and|try to|help me(?: to)?|quickly)[, ]+/u;
const tail =
  /(?:,? (?:please|for me|now|right now|quickly|fast|thanks|thank you|once|again)|,? (?:in|on) (?:my|the|this) (?:laptop|computer|pc|system|windows))$/u;
// The request without its courtesy: "can you … for me please" says nothing.
function plain(input) {
  let text = input
    .normalize("NFC")
    .toLowerCase()
    .replace(/[.!?।]+$/u, "")
    .replace(/\s+/gu, " ")
    .trim();
  for (let i = 0; i < 6; i++) {
    const next = text.replace(lead, "").replace(tail, "").trim();
    if (next === text) break;
    text = next;
  }
  return text;
}
const verb =
  /^(?:open(?: up)?|launch|start(?: up)?|go to|take me to|bring up|pull up|show me|visit|switch to|खोलो) (.+)$/u;
const hindi =
  /^(.+?) (?:ko |को )?(?:kholo|khol ?(?:do|de|lo|dena)|(?:open|start|launch) (?:karo|kar ?(?:do|de|lo|dena))|खोलो|खोल ?(?:दो|दे|लो)|ओपन (?:करो|कर ?(?:दो|दे|लो)))$/u;
const site = (name) => {
  const key = own(nicknames, name) || name;
  const found = own(sites, key);
  return found && { name: found[0], url: found[1] };
};
// A spoken or typed address, such as "github.com" or "flipkart dot com".
function address(name) {
  const host = name
    .replace(/^(?:https?:\/\/)/, "")
    .replace(/ (?:dot|डॉट) /gu, ".")
    .replace(/\/$/, "");
  if (
    host.length <= 80 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,40}[a-z0-9])?\.){1,4}(?:com|org|net|in|io|dev|ai|app|co|edu|gov|tv|me|info|uk|us|so|gg|xyz|live|news|tech|store|online)$/.test(
      host,
    )
  )
    return { name: host.replace(/^www\./, ""), url: "https://" + host + "/" };
}
function openRequest(input, platform = process.platform) {
  if (
    typeof input !== "string" ||
    input.length > 160 ||
    /[\r\n"“”]/u.test(input)
  )
    return;
  const text = plain(input);
  const asked = verb.exec(text)?.[1] || hindi.exec(text)?.[1];
  if (!asked) return;
  const scoped =
    /^(.+?) (?:in|on|using|with|mein|me|par|pe) (?:the |a |my )?(?:new tab (?:in|on) )?(?:google |microsoft |mozilla )?(chrome|edge|firefox|brave)(?: browser)?$/u.exec(
      asked,
    );
  const name = (scoped ? scoped[1] : asked).replace(/^(?:the|my|a|an) /, "");
  const bare = name.replace(
    / (?:app|application|website|web site|site|homepage|home page|page|browser|software|program)$/u,
    "",
  );
  const web = site(name) || site(bare) || address(name);
  const wantsSite =
    scoped || /(?: web| website| site| page)$/.test(name) || address(name);
  if (web && wantsSite)
    return { kind: "visit", ...web, ...(scoped && { browser: scoped[2] }) };
  if (scoped) return;
  if (platform === "win32") {
    const setting =
      /^(.+?) (?:settings?|options|setting page|सेटिंग्स?)$/u.exec(name)?.[1] ||
      (/^(?:bluetooth|wi-?fi|hotspot|night light)$/.test(name) && name);
    const page = setting && own(pages, setting);
    if (page)
      return {
        kind: "visit",
        name: setting.replace(/^./u, (c) => c.toUpperCase()) + " settings",
        url: "ms-settings:" + page,
      };
  }
  // An installed app comes before the website of the same name.
  for (const each of new Set([name, bare])) {
    const step = local("open " + each, "auto", platform);
    if (step?.action === "open") return { kind: "local", step };
  }
  if (web) return { kind: "visit", ...web };
}
// Pages inside a site that open by name, so nobody has to catch a match on a
// banner that keeps turning: "hotstar sports", "hotstar search koffee".
function sitePage(name) {
  const asked =
    /^(?:jio ?hotstar|(?:disney )?hotstar) (?:(sports?|cricket)|(?:search|find)(?: for)? (.{2,80}))$/iu.exec(
      String(name || "").trim(),
    );
  if (!asked) return;
  return asked[1]
    ? {
        name: "JioHotstar Sports",
        url: "https://www.hotstar.com/in/sports",
        page: true,
      }
    : {
        name: "JioHotstar search",
        url:
          "https://www.hotstar.com/in/explore?search_query=" +
          encodeURIComponent(asked[2]),
        page: true,
      };
}
// The website to use when the app itself isn't on this computer.
const websiteFor = (name) =>
  sitePage(name) ||
  (process.platform === "win32"
    ? require("./browser-tools").toolsRequest("open " + name) ||
      require("./browser-pages").browserPage("open " + name)
    : undefined) ||
  (name === "music" ? site("spotify") : site(name));
const siteNames = Object.keys(sites);
// Asked for a live match, so a recording of one is never the right click. A
// length such as "17m" on a picture also means a recording.
const recording =
  /\b(?:highlights?|recap|replay|clips?|trailer|promo|short highlights|best (?:moments|partnerships)|top knocks|fall of wickets|super [46]s|interview|press conference)\b/i;
function notLive(request, ...names) {
  const text = String(request || "");
  if (
    !/\blive\b/i.test(text) ||
    recording.test(text) ||
    !/\b(?:match|matches|game|cricket|football|soccer|hockey|kabaddi|tennis|badminton|sports?|vs|versus|v\/s|t20i?|odi|ipl|wpl|test|hotstar|jiohotstar)\b/i.test(
      text,
    )
  )
    return false;
  return names.some(
    (name) =>
      name &&
      (recording.test(name) ||
        (!/\blive\b/i.test(name) && /\d[ms](?![a-z])/.test(name))),
  );
}
module.exports = { openRequest, websiteFor, siteNames, plain, notLive };
