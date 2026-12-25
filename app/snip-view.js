const $ = (id) => document.getElementById(id);
let from, now;

function chosen() {
  const x = Math.min(from.x, now.x);
  const y = Math.min(from.y, now.y);
  return {
    x,
    y,
    w: Math.max(from.x, now.x) - x,
    h: Math.max(from.y, now.y) - y,
  };
}
const inside = (e) => ({
  x: Math.min(innerWidth, Math.max(0, e.clientX)),
  y: Math.min(innerHeight, Math.max(0, e.clientY)),
});
// A click that hardly moves means the whole screen.
const small = ({ w, h }) => w < 5 || h < 5;
function draw() {
  const box = chosen();
  const drag = !small(box);
  $("box").hidden = !drag;
  $("shade").hidden = drag;
  $("hint").hidden = true;
  Object.assign($("box").style, {
    left: box.x + "px",
    top: box.y + "px",
    width: box.w + "px",
    height: box.h + "px",
  });
}
document.onpointerdown = (e) => {
  if (e.button) return snip.done(null);
  document.body.setPointerCapture(e.pointerId);
  from = now = inside(e);
};
document.onpointermove = (e) => {
  if (!from) return;
  now = inside(e);
  draw();
};
document.onpointerup = (e) => {
  if (!from) return;
  now = inside(e);
  const box = chosen();
  // A thin line is a slip of the hand, not a picture and not a click.
  if (small(box) && Math.max(box.w, box.h) >= 5) {
    from = undefined;
    $("box").hidden = true;
    $("shade").hidden = $("hint").hidden = false;
    return;
  }
  snip.done(
    small(box)
      ? { x: 0, y: 0, w: 1, h: 1 }
      : {
          x: box.x / innerWidth,
          y: box.y / innerHeight,
          w: box.w / innerWidth,
          h: box.h / innerHeight,
        },
  );
};
document.oncontextmenu = (e) => e.preventDefault();
document.onkeydown = (e) => {
  if (e.key === "Escape") snip.done(null);
  if (e.key === "Enter") snip.done({ x: 0, y: 0, w: 1, h: 1 });
};
snip.picture().then(
  async (picture) => {
    if (!picture) return snip.done(null);
    $("hint").textContent = picture.hint;
    $("screen").src = picture.src;
    await $("screen").decode();
    snip.ready();
  },
  () => snip.done(null),
);
