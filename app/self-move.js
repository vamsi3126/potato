// "Move to the left", "go to the middle right", "side mein jao": where the
// person wants Potato itself. Only a whole request counts, so moving a window,
// a tab or a file keeps its own meaning.
const words = [
  [/(?:बाईं|बाएं|बाएँ|लेफ्ट|\b(?:baaye|baaen|baye|baayi)\b)/gu, "left"],
  [/(?:दाईं|दाएं|दाएँ|राइट|\b(?:daaye|daaen|daye|daayi)\b)/gu, "right"],
  [/(?:ऊपर|\b(?:upar|oopar|upper)\b)/gu, "top"],
  [/(?:नीचे|\b(?:neeche|niche|nichey|lower)\b)/gu, "bottom"],
  [/(?:बीच|सेंटर|\b(?:beech|bich|center|centre|mid)\b)/gu, "middle"],
  [/(?:कोने|\b(?:kone|kona)\b)/gu, "corner"],
  [/(?:साइड|तरफ|\btaraf\b)/gu, "side"],
  [/(?:में|पर|\b(?:mein|mai|me|par|pe|ki|ke|ko)\b)/gu, "mein"],
  [/(?:हो जाओ|चले जाओ|जाओ|जा)(?= |$)/gu, "jao"],
  [/(?:आ जाओ|आओ)(?= |$)/gu, "aao"],
  [/(?:हट जाओ|हटो|खिसको)(?= |$)/gu, "hato"],
  [/(?:खुद को|अपने आप को)/gu, "yourself"],
];
const spot = "((?:top|bottom|left|right|middle)(?:[ -](?:left|right|middle))?)";
const english = new RegExp(
  "^(move|shift|slide|go|come|stay|sit|float|hang)(?: back| over)?( yourself| itself)?(?: (?:to|at|on|in|into|towards?))?(?: (?:the|my|your))?(?: far)? " +
    spot +
    "(?:[ -]hand)?(?: (side|corner|edge))?( (?:of|on) (?:the |my )?(?:screen|display|monitor))?$",
);
const hinglish = new RegExp(
  "^(yourself )?" +
    spot +
    "(?: (side|corner))?(?: mein)?(?: (?:side|corner))?(?: mein)? (?:ho jao|chale? jao|aa jao|jao|aao|hato|khisko|khisak jao|move (?:karo|ho jao|kar do)|shift (?:karo|ho jao))$",
);
const aside =
  /^(?:(?:move|step|go|shift|get)(?: yourself)? (?:aside|away|out of (?:the|my) way|to (?:the|one) side|sideways)|(?:side|ek side|raste se)(?: mein)? (?:ho jao|chale? jao|jao|hato|hat jao)|hat jao|hato)$/;
const home =
  /^(?:go|come|move) back to (?:your|the) (?:(?:usual|normal|original|own|old) )?(?:place|spot|position)$/;

function selfMove(input) {
  if (typeof input !== "string" || input.length > 120) return;
  let text = input
    .trim()
    .toLowerCase()
    .replace(/[.!?।]+$/u, "")
    .replace(/[,\s]+/g, " ");
  const said = text;
  const name = "(?:potato|the island|your island|island|आलू|पोटैटो)";
  text = text
    .replace(/^(?:(?:hey|ok|okay|please|zara|ab|can you|could you) )+/, "")
    .replace(new RegExp("^" + name + "(?: ko)? ", "u"), "")
    .replace(new RegExp("^(move|shift|slide) " + name + "(?= )", "u"), "$1")
    .replace(/^(?:(?:please|zara|ab|can you|could you|just) )+/, "")
    .replace(/(?: please| a bit| a little| now| there)$/, "");
  const named = new RegExp("(?:^| )" + name + "(?= |$)", "u").test(said);
  for (const [from, to] of words) text = text.replace(from, to);
  text = text.replace(/\s+/g, " ").trim();
  if (aside.test(text)) return { kind: "move_potato", x: "aside" };
  if (home.test(text)) return { kind: "move_potato", x: "middle", y: "top" };
  const en = english.exec(text);
  const hi = !en && hinglish.exec(text);
  if (!en && !hi) return;
  const parts = (en ? en[3] : hi[2]).split(/[ -]/);
  const self = named || (en ? en[2] : hi[1]);
  const corner = (en ? en[4] : hi[3]) === "corner";
  // "Go to the top" is about the page unless Potato is named.
  const only = parts.length === 1 && parts[0];
  if (!self && (only === "top" || only === "bottom") && (hi || en[1] === "go"))
    return;
  const where = {};
  for (const part of parts) {
    if (part === "left" || part === "right") where.x = part;
    else if (part === "top" || part === "bottom") where.y = part;
  }
  if (parts.includes("middle")) {
    if (only) {
      where.x = "middle";
      // The middle of the screen is the middle both ways.
      if (en?.[5]) where.y = "middle";
    } else if (where.x) where.y = "middle";
    else if (where.y) where.x = "middle";
    else return;
  }
  if (parts.length === 2 && !(where.x && where.y)) return;
  if (corner) {
    where.x ??= "near";
    where.y ??= "near";
    if (where.x === "middle" || where.y === "middle") return;
  }
  return { kind: "move_potato", ...where };
}
module.exports = { selfMove };
