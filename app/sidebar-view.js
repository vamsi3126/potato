const $ = (id) => document.getElementById(id);
const side = $("side");
let state, clock;

function tick() {
  if (!state?.recording) return;
  const now = Math.max(0, Math.floor((Date.now() - state.recording) / 1000));
  const two = (n) => String(n).padStart(2, "0");
  const hours = Math.floor(now / 3600);
  const minutes = Math.floor(now / 60) % 60;
  $("time").textContent =
    (hours ? hours + ":" + two(minutes) : minutes) + ":" + two(now % 60);
  $("time").className = hours ? "long" : "";
}
function show(next) {
  if (!next) return;
  state = next;
  side.classList.toggle("left", next.side === "left");
  side.classList.toggle("recording", !!next.recording);
  $("time").hidden = !next.recording;
  clearInterval(clock);
  if (next.recording) clock = setInterval(tick, 250);
  tick();
  const names = {
    potato: next.labels.potato,
    video: next.recording ? next.labels.stop : next.labels.video,
    shot: next.labels.shot,
  };
  for (const [id, name] of Object.entries(names)) {
    $(id).title = name;
    $(id).setAttribute("aria-label", name);
  }
}
sidebar.onState(show);
sidebar.state().then(show);

// Hold the bar anywhere to move it, or its corner to change its size. A press
// that stays in place is a click on the button under it.
let held;
side.onpointerdown = (e) => {
  if (e.button) return;
  held = {
    kind: e.target.closest?.("#corner") ? "size" : "move",
    button: e.target.closest?.("button")?.id,
    x: e.screenX,
    y: e.screenY,
  };
  side.setPointerCapture(e.pointerId);
};
side.onpointermove = (e) => {
  if (!held) return;
  const x = e.screenX - held.x;
  const y = e.screenY - held.y;
  if (!held.moved && Math.hypot(x, y) < 5) return;
  held.moved = true;
  sidebar.pull(held.kind, x, y);
};
side.onlostpointercapture = side.onpointercancel = () => {
  const last = held;
  held = undefined;
  if (last?.moved) sidebar.drop();
};
side.onpointerup = (e) => {
  const last = held;
  if (!last || last.moved) return;
  held = undefined;
  const over = document
    .elementFromPoint(e.clientX, e.clientY)
    ?.closest("button")?.id;
  if (last.button && over === last.button) sidebar.press(last.button);
};
// A screen reader presses a button without a pointer.
for (const id of ["potato", "video", "shot"])
  $(id).onclick = (e) => {
    if (!e.detail) sidebar.press(id);
  };
side.oncontextmenu = (e) => {
  e.preventDefault();
  sidebar.menu();
};
