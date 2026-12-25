// Run via scripts/start.js scripts/check-window-lifecycle.js --bar-test.
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const path = require("node:path");
const fs = require("node:fs");
const { app, BrowserWindow, screen } = require("electron");

async function sideBar(expected) {
  let win;
  for (let i = 0; i < 80; i++) {
    win = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().endsWith("/sidebar.html"),
    );
    if (!!win?.isVisible() === expected) return win;
    await wait(25);
  }
  assert.fail("Expected the side bar to be " + (expected ? "open" : "closed"));
}

module.exports = async (dashboard, bar, toggle) => {
  const home = (code) => dashboard.webContents.executeJavaScript(code);
  const prompt = (code) => bar.webContents.executeJavaScript(code);
  const visible = async (expected) => {
    for (let i = 0; i < 40; i++) {
      if (
        bar.isVisible() === expected &&
        (await home(
          "document.getElementById('barToggle').getAttribute('aria-pressed')",
        )) === String(expected)
      )
        return;
      await wait(25);
    }
    assert.fail(
      "Expected bar and dashboard switch to be " +
        (expected ? "visible/on" : "hidden/off"),
    );
  };
  // Potato starts as the small bar in the corner.
  await visible(false);
  const side = await sideBar(true);
  const { workArea } = screen.getPrimaryDisplay();
  const at = side.getBounds();
  assert.ok(Math.abs(at.x + at.width - workArea.x - workArea.width) <= 2);
  assert.ok(!side.isFocused() && !side.isFocusable());
  await home("document.getElementById('barToggle').click()");
  await visible(true);
  await sideBar(false);
  await wait(250);
  assert.ok(!bar.isFocused(), "Startup must not take keyboard focus");
  assert.equal(await home("pilot.send('state').then(s=>s.voice)"), false);
  // Windows has no shortcut for the bar, so there is no hint about one.
  if (toggle) {
    assert.equal(
      await prompt("document.querySelector('#barHint kbd').textContent"),
      "Ctrl + Space",
    );
    assert.ok(
      await prompt(
        "!barHint.hidden && barHint.offsetTop >= panel.offsetHeight && barHint.getBoundingClientRect().bottom <= innerHeight + 1",
      ),
    );
  }
  if (process.argv.includes("--preview")) {
    const folder = app.getPath("userData");
    for (const [name, win] of [
      ["bar", bar],
      ["home", dashboard],
    ]) {
      fs.writeFileSync(
        path.join(folder, name + ".png"),
        (await win.webContents.capturePage()).toPNG(),
      );
    }
    console.log("Preview", folder);
  }
  await wait(1960);
  assert.ok(await prompt("barHint.hidden && innerHeight <= drawn()+1"));
  await visible(true);
  await home("document.getElementById('barToggle').click()");
  await visible(false);
  await home("document.getElementById('barToggle').click()");
  await visible(true);
  assert.ok(!dashboard.isMinimized() && !bar.isFocused());
  assert.ok(await prompt("barHint.hidden"));
  if (toggle) {
    toggle();
    await visible(false);
    toggle();
    await visible(true);
  }
  assert.ok(
    await prompt("input.hidden && !document.getElementById('go').hidden"),
    "The island rests without a text box, with its microphone",
  );
  await prompt("document.getElementById('typing').click()");
  await wait(320);
  assert.ok(
    await prompt("!input.hidden && !document.getElementById('go').hidden"),
  );
  assert.ok(
    await prompt(
      "document.getElementById('hideBar').offsetWidth>0 && document.getElementById('command').scrollWidth <= panel.offsetWidth+1",
    ),
  );
  await prompt("document.getElementById('hideBar').click()");
  await visible(false);
  await sideBar(true);
  await home("document.querySelector('footer [data-op=bar]').click()");
  await visible(true);
  console.log(
    "Startup, 2s hint, focus, microphone, footer, shortcut, close and reopen passed",
  );
};
