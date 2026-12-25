// Decides whether a mistake would cost something. Local facts come first: the
// control's own name, the app in front and the key. A model can say that a step
// pays, sends or deletes, and that only ever adds a question. It can't remove one.
const declared = ["pay", "delete", "run", "send", "move", "agree"];
// The first match wins, so the most expensive reading is the one we ask about.
const order = ["pay", "delete", "run", "send", "record", "move", "agree"];
const effects = ["none", ...declared];

// Words on buttons. Latin words need a boundary, so “Bookmarks” isn’t “Book”.
// Scripts without spaces match anywhere in the name.
const latin = {
  pay: [
    "pay(?:ment)?",
    "buy",
    "purchase",
    "check ?out",
    "subscribe",
    "donate",
    "transfer",
    "withdraw",
    "bid",
    "book(?: (?:now|it|this|room|flight|ticket|table).*)?",
    "reserve",
    "order(?: now)?$",
    "(?:place|complete|submit|confirm) (?:your |my |the )?(?:order|booking|payment|purchase)",
    "pagar",
    "comprar",
    "payer",
    "acheter",
    "commander",
    "bezahlen",
    "kaufen",
    "kostenpflichtig",
    "paga",
    "acquista",
    "betalen",
    "kopen",
    "оплатить",
    "купить",
    "zapłać",
    "kup",
    "kharid(?:o|en)",
    "bhugtan",
  ],
  delete: [
    "delete",
    "remove",
    "erase",
    "trash",
    "discard",
    "uninstall",
    "wipe",
    "destroy",
    "don[’']?t save",
    "clear (?:all|history|data)",
    "empty (?:trash|bin|recycle bin)",
    "(?:close|deactivate) account",
    "reset (?:all|everything|settings|device|this pc)",
    "format (?:disk|drive|card)",
    "eliminar",
    "borrar",
    "supprimer",
    "effacer",
    "löschen",
    "entfernen",
    "excluir",
    "apagar",
    "elimina",
    "verwijderen",
    "удалить",
    "usuń",
    "hata(?:o|yen|en)",
    "mita(?:o|yen|en)",
  ],
  send: [
    "send",
    "post",
    "publish",
    "share",
    "submit",
    "tweet",
    "invite",
    "unsubscribe",
    "report (?:spam|phishing)",
    "enviar",
    "publicar",
    "compartir",
    "compartilhar",
    "envoyer",
    "publier",
    "partager",
    "senden",
    "veröffentlichen",
    "teilen",
    "invia",
    "pubblica",
    "condividi",
    "verzenden",
    "delen",
    "отправить",
    "опубликовать",
    "wyślij",
    "bhej(?:o|en)",
    "sajha",
    // Changes on GitHub and in an editor's source control reach other people.
    "(?:commit|propose|sync) changes",
    "commit (?:and|&) (?:push|sync)",
    "push(?: origin| to .*| commits?)?$",
    "create (?:draft )?(?:pull request|repository|release)",
  ],
  run: [
    "run (?:(?:python|active|current) )?(?:file|code|script|task|build task|workflow|selection)(?: .*)?",
    "run without debugging",
    "start debugging",
  ],
  move: ["move", "rename", "new folder with selection", "replace"],
  agree: [
    "allow",
    "authori[sz]e",
    "approve",
    "grant",
    "install",
    "sign(?: (?:now|here|document))?$",
    "deploy",
    "merge",
    "i agree",
    "anumati",
  ],
};
const unspaced = {
  pay: /支付|付款|购买|購買|下单|下單|订购|訂購|結帳|结账|結賬|購入|注文|支払|予約する|결제|구매|주문|지불|ادفع|شراء|دفع|भुगतान|खरीद/u,
  delete:
    /删除|刪除|移除|清空|卸载|解除安裝|削除|消去|ゴミ箱|삭제|제거|비우기|حذف|हटाएं|हटाओ|मिटाएं|मिटाओ/u,
  send: /发送|發送|傳送|发布|發佈|發布|分享|提交|送信|投稿|共有|公開|보내기|전송|게시|공유|제출|إرسال|نشر|مشاركة|भेजें|भेजो|साझा/u,
  move: /移动|移動|重命名|重新命名|名前を変更|이동|이름 변경/u,
  agree:
    /授权|授權|允许|允許|批准|安装|安裝|許可|承認|インストール|허용|승인|설치|अनुमति/u,
};
const patterns = Object.entries(latin).map(([kind, words]) => [
  kind,
  RegExp(
    "(?<![\\p{L}\\p{N}])(?:" + words.join("|") + ")(?![\\p{L}\\p{N}])",
    "iu",
  ),
]);
// These look expensive but only open a page or sort a list.
const harmless =
  /^(?:commit changes(?:\.{3}|…)$|orders|order (?:by|history)|posts$|bookings$|payments?$|shared|move (?:up|down))/i;
function named(name) {
  if (!name || harmless.test(name)) return null;
  for (const [kind, pattern] of patterns)
    if (pattern.test(name) || unspaced[kind]?.test(name)) return kind;
  return null;
}

// Matched against a Mac bundle ID or a Windows program name.
const terminals =
  /terminal|iterm|warp|ghostty|kitty|alacritty|wezterm|hyper|tabby|rio\b|^(?:cmd|powershell|pwsh|conhost|wsl|bash|putty|mintty|openconsole)(?:\.exe)?$|vscode|^code(?: - insiders)?(?:\.exe)?$|cursor|todesktop|windsurf|vscodium|zed|jetbrains|idea64|pycharm|webstorm/i;
const messengers =
  /mobilesms|whatsapp|telegram|signal|slack|discord|teams|messenger|wechat|xinwechat|line\b|kakao|viber|skype|zoom|lark|feishu|dingtalk/i;
const mail = /apple\.mail|outlook|thunderbird|spark|airmail|olk(?:\.exe)?$/i;
const files = /apple\.finder|^explorer(?:\.exe)?$/i;
// Moving, trimming and removing on a timeline or canvas can be undone there.
const editors =
  /capcut|jianying|adobe premiere|premiere|photoshop|afterfx|after effects|audition|lightroom|illustrator|resolve|filmora|clipchamp|shotcut|kdenlive|openshot|vegas|movavi|camtasia|gimp|mspaint|paint/i;
// A calculator's Delete and Clear keys only take back digits.
const calculators = /apple\.calculator|^calculator(?:app)?(?:\.exe)?$/i;

const editing =
  /^(?:shift\+)?(?:tab|escape|left|right|up|down|home|end|pageup|pagedown|backspace|[a-z0-9,./=[\]-])$/i;
const commands =
  /^(?:primary|ctrl|alt|shift)(?:\+(?:primary|ctrl|alt|shift))?\+(?:tab|left|right|up|down|home|end|pageup|pagedown|[a-z0-9,./=[\]-])$/i;

// Return and Space press whatever is focused, so they need to know where.
function submits(step, app) {
  if (!app) return "unknown";
  if (terminals.test(app.id)) return "run";
  if (messengers.test(app.id)) return "send";
  return step.effect === "none" ? null : "unknown";
}
function key(step, app, platform) {
  const chord = step.text.toLowerCase();
  if (chord === "enter" || chord === "space") return submits(step, app);
  if (chord === "shift+enter") return null;
  if (/\+enter$/.test(chord)) return "send";
  if (/(?:^|\+)(?:delete|backspace)$/.test(chord)) {
    if (chord === "backspace") return null;
    if (chord === "shift+delete" && editors.test(app?.id || "")) return null;
    if (
      chord === "delete" &&
      (platform === "darwin" || (app && !files.test(app.id)))
    )
      return null;
    return "delete";
  }
  if (mail.test(app?.id) && chord === "primary+shift+d") return "send";
  if (chord === "primary+alt+v") return "move";
  // A pasted line break runs the command in front of it.
  if (
    (!app || terminals.test(app.id)) &&
    /^(?:primary|ctrl)\+(?:shift\+)?v$/.test(chord)
  )
    return app ? "run" : "unknown";
  return editing.test(chord) || commands.test(chord) ? null : "unknown";
}

// Returns why this step could cost something, or null if it couldn't.
function cost(step, { item, app, platform = process.platform } = {}) {
  const found = [];
  const { action } = step;
  if (action === "record") found.push("record");
  if (action === "close_tab") found.push("unknown");
  if (declared.includes(step.effect)) found.push(step.effect);
  if (action === "click" || action === "double_click") {
    if (named(step.target) === "send") found.push("send");
    let kind = named(item?.name);
    if (kind === "delete" && calculators.test(app?.id || "")) kind = null;
    if (kind) found.push(kind);
    // Nothing on this computer or in the request says what this click does.
    else if (!item && step.effect !== "none") found.push("unknown");
  }
  if (action === "drag" && !editors.test(app?.id || "")) found.push("move");
  if (action === "press") found.push(key(step, app, platform));
  if (action === "type" && /[\r\n]/.test(step.text))
    found.push(submits(step, app));
  return (
    order.find((kind) => found.includes(kind)) ||
    (found.includes("unknown") ? "unknown" : null)
  );
}

// A video playing on this computer could say “Allow”. Money, deletion and
// terminal commands need a hand, and so does a click nobody can name.
function needsHand(step, kind, item) {
  return (
    ["pay", "delete", "run", "unknown"].includes(kind) ||
    (step.action.includes("click") && !item)
  );
}
module.exports = { cost, effects, named, needsHand };
