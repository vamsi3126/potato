const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("node:path"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
app.setPath(
  "userData",
  fs.mkdtempSync(path.join(require("node:os").tmpdir(), "potato-update-")),
);
setTimeout(() => app.exit(2), 15000).unref();
app
  .whenReady()
  .then(async () => {
    const w = new BrowserWindow({
      show: false,
      width: 920,
      height: 600,
      webPreferences: {
        preload: path.resolve("app/potato-preload.js"),
        sandbox: true,
        contextIsolation: true,
      },
    });
    const d = {
      packaged: true,
      updatable: true,
      version: "0.5.0",
      daily: true,
      provider: "local",
      wake: "off",
      windows: true,
      smartMouse: true,
      spaceSupported: true,
      update: { phase: "idle" },
    };
    const calls = [];
    ipcMain.handle("potato:action", (_, op, data) => {
      calls.push([op, data]);
      if (op === "smartMouse") d.smartMouse = data;
      if (op === "routine") d.review = data ? "never" : "all";
      if (op === "chooseFile") d.taskFile = "test.png";
      if (op === "forgetFile") d.taskFile = null;
      if (op === "scan") d.update = { phase: "available", version: "0.6.0" };
      if (op === "install")
        d.update = { phase: "downloading", percent: 45, version: data };
      return d;
    });
    await w.loadFile(path.resolve("app/potato.html"));
    const run = (s) => w.webContents.executeJavaScript(s);
    // A hidden window never finishes a color transition.
    await run('document.querySelector("#upgrade").style.transition = "none"');
    for (const label of [
      "Check for updates",
      "Install & restart",
      "Downloading 45%",
    ]) {
      await new Promise((r) => setTimeout(r, 200));
      const result = await run(
        'document.querySelector("header #upgrade").getAttribute("aria-label")',
      );
      assert.equal(result, label);
      if (label === "Install & restart")
        assert.equal(
          await run(
            'getComputedStyle(document.querySelector("#upgrade")).backgroundColor',
          ),
          await run(
            '(()=>{const x=document.createElement("i");x.style.color="var(--brass)";document.body.append(x);const c=getComputedStyle(x).color;x.remove();return c})()',
          ),
        );
      if (label === "Downloading 45%")
        assert.ok(
          await run(
            'document.querySelector("#updateBar").value===45 && document.querySelector("#updateBar").offsetWidth>200 && document.querySelector("#upgrade").disabled',
          ),
        );
      console.log(result);
      await run('document.getElementById("upgrade").click()');
    }
    assert.deepEqual(calls.at(-1), ["install", "0.6.0"]);
    await run('document.querySelector("nav [data-tab=voice]").click()');
    assert.ok(
      await run(
        '!document.querySelector("#pointerCard").hidden && document.querySelector("#smartMouse").checked',
      ),
    );
    for (const enabled of [false, true]) {
      d.macBarShortcut = enabled;
      await run('document.querySelector("#smartMouse").click()');
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.deepEqual(calls.at(-1), ["smartMouse", enabled]);
      assert.equal(
        await run('document.querySelector("#smartMouse").checked'),
        enabled,
      );
      assert.match(
        await run('document.querySelector("#macBarHint").textContent'),
        enabled ? /shows or hides/ : /Input Sources/,
      );
    }
    console.log("Smart mouse and Mac shortcut status passed");
    await run('document.querySelector("nav [data-tab=models]").click()');
    for (const id of ["routine", "chooseFile", "forgetFile"]) {
      await run('document.getElementById("' + id + '").click()');
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(
        await run('document.querySelector("#routine").checked'),
        true,
      );
      assert.equal(
        await run('document.querySelector("#showFile").hidden'),
        id !== "chooseFile",
      );
      if (id === "chooseFile")
        assert.equal(
          await run('document.querySelector("#taskFile").textContent'),
          "test.png",
        );
    }
    console.log("Routine controls and selected file display passed");
    assert.ok(
      await run(
        'document.querySelector("footer").getBoundingClientRect().bottom <= innerHeight',
      ),
    );
    app.exit(0);
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
