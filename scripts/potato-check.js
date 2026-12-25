const { app, BrowserWindow } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const delay = require("node:timers/promises").setTimeout;
const dir = fs.mkdtempSync(
  path.join(require("node:os").tmpdir(), "potato-check-"),
);
app.setPath("userData", dir);
const shots = process.env.POTATO_SHOTS || dir;
for (const k of Object.keys(process.env))
  if (/API_KEY|^POTATO_/.test(k)) delete process.env[k];
const fail = (e) => {
  console.error(e);
  app.exit(1);
};
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);
setTimeout(() => fail(Error("timeout")), 55000).unref();
app.on("browser-window-created", (_, w) => {
  w.webContents.on("console-message", (_, m) => {
    if (m.level === "error") console.error(m.message);
  });
});
const cp = require("node:child_process"),
  spawn = cp.spawn;
let mock,
  started = 0,
  routed = [];
cp.spawn = (file, args, ...rest) => {
  if (args?.some((x) => String(x).endsWith("wake.ps1"))) {
    mock = new (require("node:events").EventEmitter)();
    mock.stdout = new (require("node:stream").PassThrough)();
    mock.kill = () => mock.stdout.end();
    started++;
    return mock;
  }
  if (args?.some((x) => String(x).endsWith("dictate.ps1"))) {
    const p = new (require("node:events").EventEmitter)();
    p.stdout = new (require("node:stream").PassThrough)();
    p.kill = () => p.stdout.end();
    setTimeout(() => p.stdout.write("READY\nTEXT open calculator\n"), 200);
    return p;
  }
  return spawn(file, args, ...rest);
};
const potato = require("../app/potato"),
  start = potato.start;
potato.start = (adapter) =>
  start({
    ...adapter,
    dispatch: (op, text) => {
      if (text === "open notepad" || text === "open calculator") {
        routed.push(text);
        return;
      }
      return adapter.dispatch(op, text);
    },
  });
require("../app/main");
const find = (tail) =>
  BrowserWindow.getAllWindows().find((w) =>
    w.webContents.getURL().endsWith("/" + tail),
  );
async function until(fn) {
  for (let i = 0; i < 80; i++) {
    let v = await fn();
    if (v) return v;
    await delay(100);
  }
  throw Error("Timed out " + fn);
}
(async () => {
  const hub = await until(() => find("potato.html"));
  const js = (s) => hub.webContents.executeJavaScript(s);
  await until(() => js("document.getElementById('feed')?.children.length"));
  await js("document.querySelector('[data-start]').click()");
  assert(await js("document.querySelector('dialog').open"));
  await js("document.getElementById('cancel').click()");
  for (const theme of ["light", "dark"]) {
    // The theme is chosen in Settings, which lives in the bar's window.
    await find("bar.html").webContents.executeJavaScript(
      "sky.invoke('set','theme','" + theme + "')",
    );
    await delay(450);
    assert.equal(
      await js("matchMedia('(prefers-color-scheme: dark)').matches"),
      theme === "dark",
    );
    fs.writeFileSync(
      path.join(shots, "Potato-" + theme + ".png"),
      (await hub.webContents.capturePage()).toPNG(),
    );
  }
  await js("pilot.send('wake','local')");
  mock.stdout.write("READY\nHEARD hey potato\nHEARD open notepad\n");
  await until(() => routed.length === 1);
  mock.stdout.write("HEARD open calculator\n");
  await until(() => routed.length === 2);
  mock.stdout.write("HEARD open calculator\nHEARD stop\n");
  await delay(550);
  assert.deepEqual(routed, ["open notepad", "open calculator"]);
  console.log("Wake, follow-up and pending cancellation passed");
  // Stop ends the task, then Potato listens for its name again.
  await until(() => started === 2);
  const wakeFile = path.join(dir, "potato-wake.txt");
  assert.equal(fs.readFileSync(wakeFile, "utf8"), "local");
  await js("pilot.send('wake','off')");
  await delay(2600);
  assert.equal(started, 2);
  assert.equal((await js("pilot.send('state')")).wake, "off");
  assert.equal(fs.readFileSync(wakeFile, "utf8"), "off");
  console.log("Hey Potato resumes after Stop and stays off when turned off");
  hub.restore();
  hub.focus();
  const bar = find("bar.html");
  const native = require("../app/native");
  assert.equal(typeof native.active, "function");
  const rows = "document.getElementById('feed').children.length";
  const before = await js(rows);
  await js("pilot.send('send','label Potato test')");
  await delay(550);
  assert((await js(rows)) > before);
  await js("pilot.send('stop')");
  hub.restore();
  hub.focus();
  await delay(400);
  await js("pilot.send('main')");
  await delay(550);
  console.log(
    await bar.webContents.executeJavaScript(
      "document.body.innerText.slice(0,200)",
    ),
  );
  assert(
    await bar.webContents.executeJavaScript(
      "!document.getElementById('settings').hidden",
    ),
  );
  await js("pilot.send('stop')");
  await js("pilot.send('key')");
  await delay(1150);
  const setup = await until(() => find("setup.html"));
  console.log(
    await setup.webContents.executeJavaScript(
      "document.body.innerText.slice(0,210)",
    ),
  );
  assert(
    await setup.webContents.executeJavaScript(
      "!!document.querySelector('input')",
    ),
  );
  await js("pilot.send('server')");
  await delay(650);
  assert(
    await setup.webContents.executeJavaScript(
      "!!document.querySelector('input[aria-label=\"Server address\"]')",
    ),
  );
  console.log("Custom server fields verified");
  const calls = [];
  const server = require("node:http").createServer((req, res) => {
    const chunks = [];
    req.on("data", (x) => chunks.push(x));
    req.on("end", () => {
      calls.push(req.url);
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/v1/models")
        return res.end(JSON.stringify({ data: [{ id: "potato-vision-test" }] }));
      assert.equal(req.url, "/v1/chat/completions");
      const data = JSON.parse(Buffer.concat(chunks).toString());
      assert.equal(
        data.messages[0].content[1].image_url.url,
        require("../app/connections").testPicture,
      );
      res.end(
        JSON.stringify({ choices: [{ message: { content: "red blue" } }] }),
      );
    });
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const view = (s) => setup.webContents.executeJavaScript(s);
  await view(`(()=>{
 const el=document.querySelector('[aria-label="Server address"]');
 el.value='http://127.0.0.1:${server.address().port}/v1';
 el.dispatchEvent(new Event('input'));
 [...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Connect').click();
 })()`);
  await until(() =>
    view("document.body.innerText.includes('potato-vision-test')"),
  );
  assert.deepEqual(calls, ["/v1/models", "/v1/chat/completions"]);
  await view(
    "[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Continue').click()",
  );
  await until(() =>
    js("document.getElementById('provider').textContent==='Custom endpoint'"),
  );
  // With a text AI connected, the wake words take one free spoken request.
  // Continue also closes setup by itself, sometimes before this line runs.
  if (!setup.isDestroyed()) setup.close();
  routed = [];
  await js("pilot.send('wake','local')");
  mock.stdout.write("READY\nHEARD hey potato\n");
  await until(() => routed.length === 1);
  assert.deepEqual(routed, ["open calculator"]);
  console.log("Free spoken request after Hey Potato passed");
  server.close();
  console.log(
    "Local endpoint discovery, synthetic image probe and selection passed",
  );
  console.log("Potato DESKTOP PASS");
  app.exit(0);
})().catch(fail);
