const fs = require("node:fs");
const { Resvg } = require("@resvg/resvg-js");
for (const [source, target, width] of [
  ["assets/icon.svg", "assets/tray.png", 36],
  ["assets/icon.svg", "assets/tray@2x.png", 72],
  ["assets/icon.svg", "assets/potato.png", 256],
  ["assets/icon.svg", "assets/icon.png", 1024],
]) {
  const svg = new Resvg(fs.readFileSync(source), {
    fitTo: { mode: "width", value: width },
  });
  fs.writeFileSync(target, svg.render().asPng());
}
