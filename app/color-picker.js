// Pick any color, the way a pen color is chosen in PowerPoint: move a pen over
// a field of shades. The rainbow below it turns the field to another color.
const hslToHex = (h, s, l) => {
  const a = s * Math.min(l, 1 - l);
  const part = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
      .toString(16)
      .padStart(2, "0");
  };
  return "#" + part(0) + part(8) + part(4);
};
const hexToHsl = (hex) => {
  const [r, g, b] = [1, 3, 5].map(
    (at) => parseInt(hex.slice(at, at + 2), 16) / 255,
  );
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const l = max - d / 2;
  if (!d) return [0, 0, l];
  const h =
    max === r
      ? ((g - b) / d + 6) % 6
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
};
function colorPicker(current, change) {
  let [hue, sat, light] = hexToHsl(current);
  let sending = false;
  let waiting;
  // While one color is being applied keep only the newest, so a drag stays
  // smooth and always ends on the color under the pen.
  async function send(color) {
    waiting = color;
    if (sending) return;
    sending = true;
    try {
      while (waiting) {
        const next = waiting;
        waiting = undefined;
        await change(next);
      }
    } catch (error) {
      fail(error);
    } finally {
      sending = false;
    }
  }
  const field = h("canvas.shades", {
    width: "320",
    height: "190",
    tabindex: "0",
    role: "slider",
    "aria-label": tr("Shade"),
  });
  const pen = icon(
    '<path class="nib" d="M2 22 4.500 14.500 16 3a2.100 2.100 0 0 1 3 0l2 2a2.100 2.100 0 0 1 0 3L9.500 19.500Z"/><path d="m13.500 5.500 5 5"/>',
  );
  pen.classList.add("pen");
  const range = h("input.hue", {
    type: "range",
    min: "0",
    max: "359",
    "aria-label": tr("Color"),
  });
  function paint(color) {
    const c = field.getContext("2d");
    const { width, height } = field;
    const across = c.createLinearGradient(0, 0, width, 0);
    across.addColorStop(0, hslToHex(hue, 0, 0.5));
    across.addColorStop(1, hslToHex(hue, 1, 0.5));
    c.fillStyle = across;
    c.fillRect(0, 0, width, height);
    const down = c.createLinearGradient(0, 0, 0, height);
    down.addColorStop(0, "rgb(255 255 255)");
    down.addColorStop(0.5, "rgb(255 255 255 / 0)");
    down.addColorStop(0.5, "rgb(0 0 0 / 0)");
    down.addColorStop(1, "rgb(0 0 0)");
    c.fillStyle = down;
    c.fillRect(0, 0, width, height);
    pen.style.left = sat * 100 + "%";
    pen.style.top = (1 - light) * 100 + "%";
    range.value = Math.round(hue);
    field.setAttribute("aria-valuenow", Math.round(light * 100));
    field.setAttribute("aria-valuetext", color);
  }
  function pick() {
    const color = hslToHex(hue, sat, light);
    paint(color);
    send(color);
  }
  const limit = (n) => Math.min(1, Math.max(0, n));
  const follow = (event) => {
    const box = field.getBoundingClientRect();
    sat = limit((event.clientX - box.left) / box.width);
    light = 1 - limit((event.clientY - box.top) / box.height);
    pick();
  };
  field.onpointerdown = (event) => {
    field.setPointerCapture(event.pointerId);
    follow(event);
  };
  field.onpointermove = (event) => {
    if (field.hasPointerCapture(event.pointerId)) follow(event);
  };
  field.onkeydown = (event) => {
    const [x, y] = {
      ArrowLeft: [-0.02, 0],
      ArrowRight: [0.02, 0],
      ArrowUp: [0, 0.02],
      ArrowDown: [0, -0.02],
    }[event.key] || [0, 0];
    if (!x && !y) return;
    event.preventDefault();
    sat = limit(sat + x);
    light = limit(light + y);
    pick();
  };
  range.oninput = () => {
    hue = Number(range.value);
    // Gray, black and white have no hue to turn, so start from a clear one.
    if (sat < 0.05) sat = 0.5;
    if (light < 0.05 || light > 0.95) light = 0.4;
    pick();
  };
  const node = h(
    ".picker",
    null,
    h(".lab", null, tr("Any color. Move the pen over the shades.")),
    h(".shadeBox", null, field, pen),
    range,
    tip(tr("A dark shade makes a dark window. Any other makes a light one.")),
  );
  paint(current);
  return node;
}
