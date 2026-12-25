// Cross-packaging needs the destination's optional Koffi dependency too.
const { existsSync } = require("node:fs");
const { join } = require("node:path");
const { verifySources } = require("./verify-sources");
module.exports = async ({
  appOutDir,
  electronPlatformName,
  arch,
  packager,
}) => {
  const cpu = require("builder-util").Arch[arch];
  const root =
    electronPlatformName === "darwin"
      ? join(
          appOutDir,
          packager.appInfo.productFilename + ".app",
          "Contents",
          "Resources",
        )
      : join(appOutDir, "resources");
  const entries = verifySources(
    join(root, "app.asar"),
    packager.projectDir,
    electronPlatformName === "linux"
      ? ["assets/icon.png", "packaging/omarchy/potato.lua"]
      : [],
  );
  const packaged = JSON.parse(
    require("@electron/asar").extractFile(
      join(root, "app.asar"),
      "package.json",
    ),
  );
  if (packaged.version !== require("../package.json").version)
    throw Error("Packaged Potato version does not match the release.");
  const extra = entries.find(
    (s) => !/^\/(app|assets|node_modules|package\.json)(\/|$)/.test(s),
  );
  if (extra || !entries.includes("/app/main.js"))
    throw Error(
      "Unexpected package contents: " + (extra || "missing app/main.js"),
    );
  const buildTool = entries.find((s) =>
    /\/node_modules\/(?:@electron\/asar|electron-builder|electron-winstaller|glob)\/package\.json$/.test(
      s,
    ),
  );
  if (buildTool)
    throw Error("Unexpected build dependency in app: " + buildTool);
  // The native voice engine reads these outside the archive.
  if (electronPlatformName === "win32")
    for (const file of [
      "node_modules/sherpa-onnx-win-x64/sherpa-onnx.node",
      "node_modules/sherpa-onnx-win-x64/onnxruntime.dll",
    ])
      if (!existsSync(join(root, "app.asar.unpacked", file)))
        throw Error("Missing voice engine file: " + file);
  for (const file of [
    "/app/audio.js",
    "/app/recorder.js",
    "/app/recorder-preload.js",
    "/app/recorder-view.js",
    "/app/recorder.html",
    "/app/recorder.css",
    "/app/sidebar.js",
    "/app/sidebar-preload.js",
    "/app/sidebar-view.js",
    "/app/sidebar.html",
    "/app/sidebar.css",
    "/app/snip.js",
    "/app/clips.js",
    "/app/clip-plan.js",
    "/app/clips-preload.js",
    "/app/clips-view.js",
    "/app/clips.html",
    "/app/snip-preload.js",
    "/app/snip-view.js",
    "/app/snip.html",
    "/app/snip.css",
    "/app/mic-input.js",
    "/app/mic-check.js",
    "/app/bar-bounds.js",
    "/app/gateway-url.js",
    "/app/chat-stream.js",
    "/app/controls/worker.js",
    "/app/controls/review-preload.js",
    "/app/controls/review.html",
    "/app/controls/review.css",
    "/app/setup.html",
    "/app/setup-preload.js",
    "/app/helper.html",
    "/app/coach.html",
    "/app/menu.html",
    "/app/menu-preload.js",
    "/app/tokens.css",
    "/app/controls/mac.js",
    "/app/controls/linux.js",
    "/app/controls/windows.js",
    "/app/label-worker.js",
    "/node_modules/tesseract-wasm/dist/tesseract-core.wasm",
    "/node_modules/tesseract-wasm/dist/tesseract-core-fallback.wasm",
    "/node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
  ]) {
    if (!entries.includes(file))
      throw Error("Missing application file: " + file);
  }
  if (electronPlatformName === "linux") {
    if (!existsSync(join(root, "app.asar.unpacked", "app", "gnome-portal.py")))
      throw Error(
        "The GNOME desktop portal helper must be available to Python.",
      );
    return;
  }
  // Potato ships without the bundled whisper and llama servers: voice goes
  // straight to the live AI, and Windows speech handles Hey Potato.
  const name = "koffi-" + electronPlatformName + "-" + cpu;
  if (
    !existsSync(
      join(
        root,
        "app.asar.unpacked",
        "node_modules",
        "@koromix",
        name,
        electronPlatformName + "_" + cpu,
        "koffi.node",
      ),
    )
  )
    throw Error(
      "Missing " +
        name +
        ". Install dependencies on the target platform before packaging.",
    );
};
