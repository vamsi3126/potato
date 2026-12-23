// "Decrease the sound in YouTube" changes the player with its own arrow keys.
// Only a request that names the laptop, or one without any YouTube window,
// uses the keyboard's volume keys. Every word must be understood: a request
// with anything else in it goes to the AI.
const set = (words) => new Set(words.split(" "));
const nouns = set(
  "volume sound audio awaaz awaz aawaz avaaz आवाज आवाज़ वॉल्यूम वॉल्युम साउंड",
);
const lower = set(
  "decrease reduce lower down less kam quieter softer dheemi dheere कम धीमी धीमा घटाओ ghatao",
);
const higher = set(
  "increase raise up more louder higher badhao badha badhado tez zyada jyada बढ़ाओ बढ़ा तेज ज्यादा",
);
const most = set("full max maximum");
const laptop = set("laptop system computer pc windows लैपटॉप कंप्यूटर");
const video = set("youtube video player यूट्यूब वीडियो");
const filler = set(
  "can could you would please the this my of in on for from a an little bit some make it turn put set by to percent % using with keys key ka ki ke ko mein me par pe se thoda thodi thora kar karo kardo do de dena dijiye का की के को में पर से थोड़ा थोड़ी कर करो दो दे",
);
function volumeRequest(text) {
  const words = text
    .normalize("NFC")
    .replace(/you tube/g, "youtube")
    .replace(/youtube['’]s/g, "youtube")
    .replace(/(\d)\s*%/g, "$1 percent")
    .split(/[\s,]+/)
    .filter(Boolean);
  if (words.length > 16) return;
  let direction = 0,
    amount,
    named = false,
    site = false,
    where;
  for (const [i, word] of words.entries()) {
    if (/^\d{1,3}$/.test(word)) {
      if (amount !== undefined || +word > 100) return;
      amount = { value: +word, to: words[i - 1] === "to" };
    } else if (nouns.has(word)) named = true;
    else if (lower.has(word) || higher.has(word)) {
      const next = lower.has(word) ? -1 : 1;
      if (direction && direction !== next) return;
      direction = next;
      if (/^(?:louder|quieter|softer)$/.test(word)) named = true;
    } else if (most.has(word)) amount = { value: 100, to: true };
    else if (laptop.has(word)) where = "laptop";
    else if (video.has(word)) site = true;
    else if (!filler.has(word)) return;
  }
  // "Increase the volume by" is still being said.
  if (!named || /^(?:by|to)$/.test(words.at(-1))) return;
  if (where && site) return;
  if (!direction && !amount?.to) return;
  return {
    kind: "browser_control",
    op: "volume",
    where: where || (site ? "youtube" : "any"),
    direction,
    ...(amount && (amount.to ? { to: amount.value } : { by: amount.value })),
  };
}
// Key presses, each worth `size` percent. A set level starts from silence.
function volumePresses({ direction, by = 10, to }, size) {
  if (to !== undefined)
    return [
      ...Array(to === 100 ? 0 : Math.ceil(100 / size)).fill("down"),
      ...Array(Math.round(to / size)).fill("up"),
    ];
  return Array(Math.max(1, Math.round(by / size))).fill(
    direction < 0 ? "down" : "up",
  );
}
const youtubeTitle = (title) =>
  /(?:^|[-–—] )YouTube(?: [-–—]|$)/i.test(String(title || ""));
module.exports = { volumeRequest, volumePresses, youtubeTitle };
