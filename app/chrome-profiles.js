// "Open Chrome with the first profile" starts Chrome in that profile, instead
// of leaving the "Who's using Chrome?" window to be clicked through. Without a
// profile Potato asks which one. Then the names in that question, and nothing
// else from Chrome's list, reach the AI so it can ask aloud.
const fs = require("node:fs");
const path = require("node:path");

const ordinals = [
  ["first", "1st", "one", "pehla", "pehle", "pehli", "पहला", "पहली", "पहले"],
  ["second", "2nd", "two", "dusra", "dusre", "dusri", "दूसरा", "दूसरी", "दूसरे"],
  ["third", "3rd", "three", "teesra", "teesre", "teesri", "तीसरा", "तीसरी"],
  ["fourth", "4th", "four"],
  ["fifth", "5th", "five"],
  ["sixth", "6th", "six"],
  ["seventh", "7th", "seven"],
  ["eighth", "8th", "eight"],
  ["ninth", "9th", "nine"],
  ["tenth", "10th", "ten"],
];
function position(word) {
  if (/^\d{1,2}$/.test(word)) return +word || undefined;
  const index = ordinals.findIndex((names) => names.includes(word));
  return index < 0 ? undefined : index + 1;
}
const chromeName = "(?:the |my )?(?:google )?(?:chrome|क्रोम)(?: browser)?";
const forms = [
  // open google chrome with (the) first profile
  RegExp(
    `^(?:(?:open|launch|start)(?: up)? )?${chromeName}(?:,? (?:with|in|on|using|as|and (?:select|choose|click|click on|pick|use)|ko|mein|me))? (?:the |my )?(.+?) (?:profile|account|प्रोफाइल)(?: (?:ke saath|se|mein|me|par|pe|में|से))?(?: (?:kholo|khol do|open karo|open kar do|खोलो|खोल दो))?$`,
    "u",
  ),
  // open chrome (with) profile 1
  RegExp(
    `^(?:(?:open|launch|start)(?: up)? )?${chromeName}(?:,? (?:with|in|on|using|as))? (?:the |my )?(?:profile|account)(?: (?:number|no\\.?|named|called))?:? (.+)$`,
    "u",
  ),
  // open the first profile in chrome
  RegExp(
    `^(?:open|launch|start)(?: up)? (?:the |my )?(.+?) (?:profile|account) (?:in|on|of) ${chromeName}$`,
    "u",
  ),
];
// Returns the profile that was asked for: its position as text, or its name.
// A name only counts when the model sent it, not when it was guessed from
// speech: "Chrome with my Gmail account" may mean something else.
function profileRequest(text, names = false) {
  if (typeof text !== "string" || text.length > 120) return;
  const words = text
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim();
  for (const form of forms) {
    const asked = form.exec(words)?.[1]?.trim();
    if (!asked) continue;
    const at = position(asked);
    if (at) return String(at);
    if (names) return asked;
  }
}
const stateFile = () =>
  path.join(
    process.env.LOCALAPPDATA || "",
    "Google",
    "Chrome",
    "User Data",
    "Local State",
  );
const readState = () => fs.readFileSync(stateFile(), "utf8");
// The profiles on this computer, in the order Chrome shows them.
function savedProfiles(read = readState) {
  let known, order, last;
  try {
    const saved = JSON.parse(read()).profile;
    known = saved.info_cache;
    order = saved.profiles_order;
    last = saved.last_used;
  } catch {}
  if (!known || typeof known !== "object")
    throw Error("Chrome's list of profiles could not be read.");
  const listed = Array.isArray(order) ? order : [];
  const folders = [...new Set([...listed, ...Object.keys(known)])].filter(
    (name) =>
      Object.hasOwn(known, name) && /^(?:Default|Profile \d{1,4})$/.test(name),
  );
  return { known, folders, last };
}
// The folder of that profile.
function profileDirectory(wanted, read) {
  const { known, folders } = savedProfiles(read);
  const at = position(wanted);
  if (at) {
    if (folders[at - 1]) return folders[at - 1];
    throw Error("Chrome has only " + folders.length + " profiles.");
  }
  const name = wanted.toLowerCase();
  const called = (test) =>
    folders.filter((folder) =>
      [known[folder].name, known[folder].gaia_name].some(
        (n) => typeof n === "string" && n && test(n.toLowerCase()),
      ),
    );
  for (const test of [
    (n) => n === name,
    (n) => n.split(/\s+/u).includes(name),
  ]) {
    const found = called(test);
    if (found.length === 1) return found[0];
    if (found.length)
      throw Error(
        "Several Chrome profiles have that name. Which number is it?",
      );
  }
  throw Error("No Chrome profile has that name. Which number is it?");
}
// "Open Chrome", said in so many words. "Open Gmail in Chrome" is not one.
const opensChrome = (text) =>
  /(?:^|\s)(?:open|launch|start)(?: up)? (?:the |my |a )?(?:google )?chrome(?:['’]s)?(?! (?:\w+ )?(?:extensions?|add-?ons?|settings?|history|downloads?|bookmarks?|passwords?|flags)\b)(?:\s|[.,!?]|$)|(?:^|\s)(?:chrome|क्रोम)(?: browser)?(?: ko)? (?:kholo|khol|kholna|open|chalu|start|खोलो|खोल|खोलना|ओपन|चालू)(?:\s|[।.,!?]|$)/iu.test(
    String(text || ""),
  );
const asksProfile = (text) =>
  /^(?:Chrome has \d+ profiles\. Which one do you want\?|\d+ Chrome profiles have that name\. Which number)/.test(
    String(text || ""),
  );
const plain = (text) =>
  String(text || "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s@._-]/gu, " ")
    .replace(/[.]+(?=\s|$)/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
// Asks once which profile to open and understands the short answer to it.
class ProfileChoice {
  constructor({ read = readState, now = () => performance.now() } = {}) {
    this.read = read;
    this.now = now;
  }
  clear() {
    this.asked = null;
  }
  // A profile was opened. Nobody is asked again in the middle of the work.
  choose(profile) {
    this.clear();
    this.chosen = profile;
  }
  // The profile Chrome used last, for work that needs Chrome without anyone
  // having asked for Chrome itself.
  usual() {
    const at = this.list().findIndex((p) => p.last);
    return at < 0 ? undefined : String(at + 1);
  }
  // What to do about Chrome without a profile: "ask", or the profile to open.
  // Undefined leaves the open window as it is.
  decide(words, { open, alone }) {
    const said = this.pick(words) || this.mentioned(words);
    if (said) return said;
    const other =
      /\b(?:another|other|different|change|switch)\b.{0,20}\b(?:profile|account)\b/i.test(
        words,
      );
    if (!other) {
      if (this.chosen && (open || !alone))
        return open ? undefined : this.chosen;
      if (!opensChrome(words)) return open ? undefined : this.usual();
    }
    return "ask";
  }
  list() {
    try {
      const { known, folders, last } = savedProfiles(this.read);
      const clean = (name) =>
        String(name || "")
          .replace(/[\p{Cc}\p{Cf}]/gu, " ")
          .replace(/\s+/gu, " ")
          .trim()
          .slice(0, 40);
      const names = folders.map((f) => clean(known[f].name) || f);
      return folders.map((folder, i) => {
        // Profiles with the same name are told apart by their Google name.
        const twin = names.some(
          (n, j) => j !== i && plain(n) === plain(names[i]),
        );
        const google = twin && clean(known[folder].gaia_name);
        return {
          name:
            google && plain(google) !== plain(names[i])
              ? names[i] + " (" + google + ")"
              : names[i],
          last: folder === last,
        };
      });
    } catch {
      return [];
    }
  }
  // The task runs with the chosen profile once the answer comes. Without one
  // the AI carries on, because opening Chrome was only a step of its work.
  ask(task, rest = []) {
    const names = this.list().map((p) => p.name);
    if (names.length < 2) return;
    this.asked = { task, rest, until: this.now() + 300000 };
    return (
      "Chrome has " +
      names.length +
      " profiles. Which one do you want? " +
      names.map((name, i) => i + 1 + ". " + name).join(", ")
    );
  }
  get waiting() {
    return !!this.asked && this.now() < this.asked.until;
  }
  // The number of the profile that a short answer names, as text.
  pick(text) {
    const found = this.answer(text);
    return typeof found === "string" ? found : undefined;
  }
  // The same, or the list of numbers when several profiles have that name.
  answer(text) {
    if (!this.waiting || typeof text !== "string" || text.length > 80) return;
    const profiles = this.list();
    const named = (words) => {
      const names = profiles.map((p) => plain(p.name));
      for (const test of [
        (n) => n === words,
        (n) => (" " + n + " ").includes(" " + words + " "),
      ]) {
        const found = names.flatMap((n, i) => (test(n) ? [i + 1] : []));
        if (found.length) return found.length === 1 ? String(found[0]) : found;
      }
    };
    let words = plain(text);
    if (!words) return;
    const whole = profiles.flatMap((p, i) =>
      plain(p.name) === words ? [String(i + 1)] : [],
    );
    if (whole.length === 1) return whole[0];
    words = words
      .replace(
        /^(?:(?:please|ok|okay|yes|haan|open|use|choose|select|pick|take|with|in|i want|it's|its|google|chrome|the|my|profile|account|number|no|option)\s+)+(?=\S)/u,
        "",
      )
      .replace(
        /(?:\s+(?:one|profile|account|please|number|wala|wali|wale|vala|vali|waala|ko|se|kholo|khol do|open karo|वाला|वाली|वाले|प्रोफाइल|खोलो|खोल दो))+$/u,
        "",
      );
    // A number is a place in the list, even when a name contains it too.
    const number = position(words);
    if (number && number <= profiles.length) return String(number);
    const at = named(words);
    if (at) return at;
    if (
      /^(?:any|anyone|any of them|whichever|last used|the last used|same|same as before|koi bhi|कोई भी)$/u.test(
        words,
      )
    )
      return String(profiles.findIndex((p) => p.last) + 1 || 1);
    if (/^(?:last|aakhri|akhri|आखिरी)$/u.test(words))
      return String(profiles.length);
  }
  // A profile that a longer request already names, such as "open Chrome with
  // my work account and check the mail".
  mentioned(text) {
    const words = " " + plain(text) + " ";
    if (!/ (?:profile|account|प्रोफाइल) /u.test(words)) return;
    const profiles = this.list();
    const found = profiles.flatMap((p, i) => {
      const name = plain(p.name);
      return name &&
        (words.includes(" " + name + " profile ") ||
          words.includes(" " + name + " account ") ||
          words.includes(" profile " + name + " ") ||
          words.includes(" account " + name + " "))
        ? [i + 1]
        : [];
    });
    if (found.length === 1) return String(found[0]);
    const near = / (\S+) (?:profile|account|प्रोफाइल) /u.exec(words)?.[1] ?? "";
    const after = / (?:profile|account)(?: number| no)? (\S+) /u.exec(words);
    const number =
      position(near) || (/^\d+$/.test(after?.[1]) && position(after[1]));
    if (number && number <= profiles.length) return String(number);
  }
  // The task to run for a short answer, or undefined. Reading it, as a partial
  // transcript does, uses nothing up.
  match(text) {
    if (!this.asked?.task) return;
    const profile = this.answer(text);
    if (!profile) return;
    if (typeof profile !== "string")
      return {
        kind: "clarify",
        message:
          profile.length +
          " Chrome profiles have that name. Which number do you want: " +
          profile.join(", ").replace(/, (\d+)$/, " or $1") +
          "?",
      };
    const { task, rest } = this.asked;
    const fill = (item) =>
      opensAnyProfile(item)
        ? { ...item, step: { ...item.step, profile } }
        : item;
    return {
      ...(task.kind === "plan"
        ? { ...task, steps: task.steps.map(fill) }
        : fill(task)),
      ...(rest.length ? { rest } : {}),
    };
  }
}
// A step that opens Chrome without saying in which profile.
const opensAnyProfile = (task) =>
  task?.kind === "local" &&
  task.step?.action === "open" &&
  task.step.text === "chrome" &&
  !task.step.profile;
module.exports = {
  profileRequest,
  profileDirectory,
  ProfileChoice,
  opensChrome,
  asksProfile,
  opensAnyProfile,
};
