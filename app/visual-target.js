const { LabelPool, matchLabel } = require("./pointing");
const { findLabel, cleanName, hit, labelText } = require("./controls/map");
const {
  spokenControl,
  mediaControl,
  choose,
  onCard,
  verifyChoices,
} = require("./controls/spoken");
const { semantic } = require("./evidence");
const { hoveredControl } = require("./control-choice");
let pool;
function closeVision() {
  pool?.close();
  pool = null;
}
function textPool() {
  return (pool ??= new LabelPool({
    timeout: 4400,
    idleMs: 30000,
    raw: true,
    decode: (img) => ({ ...img.getSize(), data: img.toBitmap() }),
  }));
}
async function locate(image, label, signal) {
  const result = await textPool().read(image, signal);
  signal.throwIfAborted();
  return result && matchLabel(result.words, label, result.width, result.height);
}
// One exact line on the entire display, then the same line at double
// resolution inside a small crop. No text or screenshot is written to disk.
async function zoomTarget(frame, label, signal) {
  if (
    typeof frame !== "string" ||
    !frame.startsWith("data:image/") ||
    !cleanName(label) ||
    !/^[a-z][a-z0-9 -]{1,47}$/i.test(label)
  )
    return;
  const image = require("electron").nativeImage.createFromDataURL(frame);
  const { width, height } = image.getSize();
  if (width < 32 || height < 32) return;
  const scale = Math.min(1, Math.sqrt(3900000 / (width * height)));
  const preview =
    scale < 1
      ? image.resize({ width: Math.floor(width * scale), quality: "best" })
      : image;
  const match = await locate(preview, label, signal);
  if (!match) return;
  const cx = (width * match.x) / 1000,
    cy = (height * match.y) / 1000;
  const w = Math.min(760, width),
    h = Math.min(200, height);
  const x = Math.max(0, Math.min(width - w, Math.round(cx - w / 2)));
  const y = Math.max(0, Math.min(height - h, Math.round(cy - h / 2)));
  const crop = image
    .crop({ x, y, width: w, height: h })
    .resize({ width: w * 2, height: h * 2, quality: "best" });
  const fine = await locate(crop, label, signal);
  if (!fine) return;
  const px = x + (fine.x * w) / 1000,
    py = y + (fine.y * h) / 1000;
  if (Math.abs(cx - px) > 9 / scale || Math.abs(cy - py) > 5 / scale) return;
  return {
    x: Math.round((px * 1000) / width),
    y: Math.round((py * 1000) / height),
  };
}
// Find a button's words close to the point where the model saw it, in full
// resolution. Long lines are skipped: those are sentences, not buttons.
const plain = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/([a-z]{3})s(?= |$)/g, "$1");
function nearWords(words, target, at) {
  if (/[^\x00-\x7f]/.test(target)) return null;
  const wanted = plain(target).replace(
    /(?: (?:button|tab|link|card|option|icon|menu|tile))+$/,
    "",
  );
  if (wanted.length < 3) return null;
  const count = wanted.split(" ").length;
  const found = [];
  let line = [];
  const lines = [];
  for (const word of words) {
    const text = plain(word.text);
    const last = line.at(-1)?.rect;
    // The reader joins the titles of cards side by side into one line.
    if (last && word.rect.left - last.right > 1.2 * (last.bottom - last.top)) {
      lines.push(line);
      line = [];
    }
    if (text) line.push({ ...word, text });
    if (!(word.flags & 2)) continue;
    lines.push(line);
    line = [];
  }
  lines.push(line);
  for (const line of lines)
    if (line.length <= count + 2)
      for (let i = 0; i + count <= line.length; i++) {
        const run = line.slice(i, i + count);
        if (
          run.map((w) => w.text).join(" ") !== wanted ||
          run.some((w) => w.confidence < 0.6)
        )
          continue;
        const x = (run[0].rect.left + run.at(-1).rect.right) / 2;
        const y =
          (Math.min(...run.map((w) => w.rect.top)) +
            Math.max(...run.map((w) => w.rect.bottom))) /
          2;
        found.push({ x, y, far: Math.hypot(x - at.x, y - at.y) });
      }
  found.sort((a, b) => a.far - b.far);
  const [first, second] = found;
  return first && !(second && second.far < first.far * 1.5 + 20) ? first : null;
}
async function readNear(step, signal, crop) {
  if (/[^\x00-\x7f]/.test(step.target)) return null;
  const w = 300,
    h = 280;
  const x = Math.max(0, Math.min(1000 - w, step.x - w / 2)),
    y = Math.max(0, Math.min(1000 - h, step.y - h / 2));
  let image = require("electron").nativeImage.createFromDataURL(
    await crop({ x, y, w, h }),
  );
  signal.throwIfAborted();
  const size = image.getSize();
  if (size.width < 32 || size.height < 32) return null;
  const scale = Math.min(2, Math.sqrt(3500000 / (size.width * size.height)));
  image = image.resize({
    width: Math.floor(size.width * scale),
    quality: "best",
  });
  const result = await textPool().read(image, signal);
  signal.throwIfAborted();
  const spot =
    result &&
    nearWords(result.words, step.target, {
      x: ((step.x - x) * result.width) / w,
      y: ((step.y - y) * result.height) / h,
    });
  return (
    spot && {
      x: Math.round((x + (spot.x * w) / result.width) * 100) / 100,
      y: Math.round((y + (spot.y * h) / result.height) * 100) / 100,
    }
  );
}
function ordered(items, role) {
  const rows = [];
  for (const c of items
    .filter((c) => c.role === role)
    .sort((a, b) => a.y - b.y || a.x - b.x)) {
    let row = rows.at(-1);
    if (!row || Math.abs(c.y - row[0].y) > Math.min(c.h, row[0].h) * 0.45)
      rows.push((row = []));
    row.push(c);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}
async function identify(guard, task, step, check, smart, note, expected) {
  const { signal } = guard;
  const same = () => {
    signal.throwIfAborted();
    if (expected && expected !== guard.activeWindow())
      throw Error("The active window changed.");
  };
  // Wait briefly for a just-opened menu or page to populate its controls.
  const passes = task.desired != null || task.card ? 5 : 2;
  for (let pass = 0; pass < passes; pass++) {
    same();
    const frame = await guard.read();
    await check();
    same();
    await guard.observe(frame);
    const items = (await guard.observation?.map) || [];
    same();
    if (task.media) {
      const match = mediaControl(items, task);
      const item = match?.item;
      if (item && hit(items, item.x, item.y) === item) {
        await check();
        same();
        await guard.select(item);
        same();
        if (match.satisfied) return null;
        return {
          ...step,
          target: item.name,
          x: item.x,
          y: item.y,
          ordinalOnly: true,
          media: task.label,
          goal: true,
        };
      }
    } else if (task.desired != null || task.alias) {
      let matches = items.filter(
        (c) =>
          (task.alias
            ? ["button", "menuitem"]
            : ["switch", "checkbox"]
          ).includes(c.role) && labelText(c.name) === task.label,
      );
      if (!matches.length && !task.alias)
        matches = onCard(items, task.label, ["switch", "checkbox"]);
      const item = choose(matches, task.position, task.choices);
      if (item && hit(items, item.x, item.y) === item) {
        const state = item.target.control.selected;
        if (!task.alias && typeof state !== "boolean")
          throw Error("Could not read the switch.");
        await guard.select(item);
        same();
        if (!task.alias && state === task.desired) return null;
        return {
          ...step,
          target: item.name,
          x: item.x,
          y: item.y,
          ordinalOnly: true,
          desired: task.desired,
        };
      }
    } else if (task.ordinal != null) {
      const candidates = task.filter
        ? items.filter((c) => findLabel([c], { label: task.filter }))
        : items;
      const cards = ordered(candidates, task.role);
      const eligible = task.video
        ? cards.filter((c) => videoTitle(c.name))
        : cards;
      verifyChoices(eligible, task.choices);
      const item = eligible.at(task.ordinal);
      if (item && hit(items, item.x, item.y) === item) {
        await guard.select(item);
        same();
        return {
          ...step,
          ...(task.video ? { videoTitle: videoTitle(item.name) } : {}),
          ...(semantic(item.name) ? { goal: true } : {}),
          target: item.name,
          x: item.x,
          y: item.y,
          ordinalOnly: true,
        };
      }
    } else {
      const item = task.anchor
        ? hoveredControl(items, task.anchor, await check())
        : (spokenControl(items, task, smart) ??
          // "Details of Netmirror": the button on that card.
          (task.card &&
            choose(
              onCard(items, task.card, ["button"], task.button),
              task.position,
              task.choices,
            )));
      if (task.anchor) {
        same();
        if (!(await guard.access.run("matches", item.target)))
          throw Error("The hovered control is no longer available.");
      }
      if (item) {
        if (hit(items, item.x, item.y) !== item)
          throw Error("The control is covered. No input was sent.");
        // Bind this name to the native control before moving the cursor.
        // Rechecking a corrected name must not pick another identically
        // labelled control if the list moves while the pointer travels.
        await check();
        same();
        await guard.select(item);
        same();
        return {
          ...step,
          target: item.name,
          x: item.x,
          y: item.y,
          ordinalOnly: true,
          // Preserve the caller's goal choice for an exact name. A corrected
          // spelling such as "konekt" gains its goal only after resolution.
          ...(step.action === "click" &&
          semantic(item.name) &&
          (task.anchor || !semantic(task.label))
            ? { goal: true }
            : {}),
        };
      }
      // OCR cannot prove a position relative to other native controls.
      // Never turn a missing hover target into movement to a default point.
      const needsItem =
        task.role ||
        task.position ||
        task.choices !== undefined ||
        step.action === "move";
      if (!smart && !needsItem) return step;
      if (pass && smart && !task.position && task.choices === undefined) {
        note("Checking the label at 2× zoom");
        const point = await zoomTarget(frame, step.target, signal);
        await check();
        same();
        if (!point) {
          if (needsItem)
            throw Error("Could not uniquely identify that control.");
          return step;
        }
        // Never override a different accessible control with a pixel guess.
        if (
          items.some(
            (c) =>
              point.x >= c.left &&
              point.x < c.left + c.w &&
              point.y >= c.top &&
              point.y < c.top + c.h,
          )
        )
          throw Error("The text and control do not agree.");
        return { ...step, ...point, visualOnly: true };
      }
    }
    if (pass < passes - 1) {
      await guard.delay(pass ? 300 : 165);
      await check();
    }
  }
  throw Error("Could not uniquely identify that control.");
}
function videoTitle(value) {
  if (
    /\b(?:sponsored|advertisement|ads?|shorts?|promoted)\b|विज्ञापन/i.test(value)
  )
    return;
  const name = value.toLowerCase();
  const title = name
    .replace(
      /(?:\s*[-,·]?\s*(?:\d{1,2}:\d{2}(?::\d{2})?|(?:\d+ (?:hours?|minutes?|seconds?)\s*)+|video))$/,
      "",
    )
    .trim();
  if (name !== title && title.length >= 3) return title;
}
module.exports = {
  identify,
  closeVision,
  ordered,
  zoomTarget,
  videoTitle,
  nearWords,
  readNear,
};
