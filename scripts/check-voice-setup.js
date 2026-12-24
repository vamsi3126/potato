// Walk through teaching Potato a voice in the real dashboard, with the real
// model. A synthetic Windows voice stands in for the microphone.
const { app, BrowserWindow, shell } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const child = require("node:child_process");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { setTimeout: wait } = require("node:timers/promises");
const { lines } = require("../app/voice-id");

const limit = setTimeout(() => {
  console.error("Voice setup check timed out");
  process.exit(1);
}, 80000);
limit.unref();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "potato-test-"));
app.setPath("userData", dir);
shell.openExternal = async () => {};
for (const name of ["OPENAI", "GEMINI", "OPENROUTER", "DEEPSEEK", "AI_GATEWAY"])
  delete process.env[name + "_API_KEY"];

// Two speakers from Windows, as 16 kHz wave files.
const said = [...lines, "Hey Potato."];
const script = `Add-Type -AssemblyName System.Speech
$f=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,'Sixteen','Mono')
$texts=[Console]::In.ReadToEnd() | ConvertFrom-Json
foreach($v in 'David','Zira'){for($i=0;$i -lt $texts.Count;$i++){
$s=[System.Speech.Synthesis.SpeechSynthesizer]::new();$s.SelectVoice("Microsoft $v Desktop")
$s.SetOutputToWaveFile((Join-Path $env:POTATO_TEST_VOICES "$v$i.wav"),$f);$s.Speak($texts[$i]);$s.Dispose()}}`;
child.execFileSync("powershell.exe", ["-NoProfile", "-Command", script], {
  input: JSON.stringify(said),
  env: { ...process.env, POTATO_TEST_VOICES: dir },
});
const clip = (name, i) =>
  fs.readFileSync(path.join(dir, name + i + ".wav")).toString("base64");

// The wake listener is simulated; its lines carry the recorded sound.
let listener;
const spawn = child.spawn;
child.spawn = (exe, args, options) => {
  if (!args?.some((x) => String(x).endsWith("wake.ps1")))
    return spawn(exe, args, options);
  listener = new EventEmitter();
  listener.stdout = new PassThrough();
  listener.args = args;
  listener.kill = () => {};
  return listener;
};
require("../app/main");

async function main() {
  await app.whenReady();
  const until = async (test, what) => {
    for (let i = 0; i < 400; i++) {
      if (await test()) return;
      await wait(25);
    }
    throw Error("Timeout waiting for " + what);
  };
  const find = () =>
    BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().endsWith("potato.html"),
    );
  await until(() => find() && !find().webContents.isLoading(), "Potato");
  const w = find();
  const js = (code) => w.webContents.executeJavaScript(code, true);
  const picture = async (name) => {
    if (!process.env.POTATO_TEST_IMAGES) return;
    await wait(350);
    fs.writeFileSync(
      path.join(process.env.POTATO_TEST_IMAGES, name + ".png"),
      (await w.webContents.capturePage()).toPNG(),
    );
  };
  w.show();
  w.focus();
  await until(() => js("!!current.owner"), "the voice state");
  assert.equal(await js("teach.dialog.open"), false, "Not before setup");
  // The offer appears by itself once Potato is set up.
  await js("paint({ ...current, configured: true })");
  if (!(await js("teach.dialog.open"))) {
    console.log("The window had no focus, so the offer was opened by hand");
    await js("openTeach()");
  }
  await picture("1-intro");
  // Feed recorded blocks where the microphone would deliver them.
  await js(`window.openMicrophoneInput = async () => ({
    getTracks: () => [{ stop() {} }], getAudioTracks: () => [{}],
  });
  window.startMicPcm = async (_c, _s, _a, receive) => { window.feed = receive; };
  window.speak = (base64) => {
    const raw = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const pcm = new Int16Array(raw.slice(46, 46 + ((raw.length - 46) & ~1)).buffer);
    const all = new Int16Array(pcm.length + 32000);
    all.set(pcm, 8000);
    for (let i = 0; i + 320 <= all.length; i += 320) feed(all.slice(i, i + 320).buffer);
  };
  $("teachNext").click()`);
  await until(
    () => js("teach.step === 'lines' && !$('teachLevel').hidden"),
    "the first line",
  );
  await picture("2-line");
  for (let i = 0; i < lines.length; i++) {
    if (i === 2) {
      // Another person reading a line is not learned.
      await js(`speak(${JSON.stringify(clip("Zira", i))})`);
      await until(
        () => js("$('teachText').textContent.includes('different')"),
        "the other voice to be refused",
      );
      assert.equal(await js("teach.at"), 2);
      await picture("3-different");
    }
    await js(`speak(${JSON.stringify(clip("David", i))})`);
    await until(() => js(`teach.at === ${i + 1}`), "line " + (i + 1));
  }
  await until(() => listener, "the real listener");
  assert.ok(listener.args.includes("-Audio"));
  listener.stdout.write("READY\n");
  await until(
    () => js("$('teachText').textContent.includes('once more')"),
    "the last check",
  );
  listener.stdout.write("HEARD hey potato\t" + clip("Zira", 5) + "\n");
  await until(
    () => js("$('teachText').textContent.includes('Almost')"),
    "another voice to fail the last check",
  );
  await picture("4-check");
  listener.stdout.write("HEARD hey potato\t" + clip("David", 5) + "\n");
  await until(() => js("teach.step === 'done'"), "the owner to pass");
  await picture("5-done");
  await js("$('teachNext').click()");
  await until(() => js("current.owner.on && !teach.dialog.open"), "the end");
  const saved = fs.readFileSync(path.join(dir, "potato-voice.enc"));
  assert.ok(!saved.includes("prints"), "The voiceprint is encrypted");
  console.log("Learned a voice and refused another one");

  // Every day: only that voice wakes Potato.
  listener = null;
  await js("pilot.send('wake', 'local')");
  await until(() => listener, "the listener");
  assert.ok(listener.args.includes("-Audio"));
  listener.stdout.write("READY\n");
  await until(() => js("current.wake === 'standby'"), "standby");
  listener.stdout.write("HEARD hey potato\t" + clip("Zira", 5) + "\n");
  await until(
    () => js("$('feed').textContent.includes('Ignored a voice')"),
    "the stranger to be ignored",
  );
  assert.equal(await js("current.wake"), "standby");
  listener.stdout.write("HEARD hey potato\n");
  await wait(300);
  assert.equal(await js("current.wake"), "standby", "No sound, no trust");
  listener.stdout.write("HEARD hey potato\t" + clip("David", 5) + "\n");
  await until(() => js("current.wake === 'awake'"), "the owner to wake it");
  await js("tab('voice')");
  await js("$('ownerCard').scrollIntoView({ block: 'center' })");
  await picture("6-settings");
  console.log("Only the owner wakes Potato");
}
main().then(
  () => {
    console.log("VOICE SETUP PASS");
    process.exit(0);
  },
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
