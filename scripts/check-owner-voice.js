// Run with node scripts/start.js scripts/check-owner-voice.js [path-to-app.asar]
// Two Windows voices talk during a live session. Only the one Potato learned
// may reach the simulated Gemini server. Fresh profile, blank screen.
const { app, BrowserWindow } = require("electron");
const { EventEmitter } = require("node:events");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const delay = require("node:timers/promises").setTimeout;
const assert = require("node:assert/strict");
const repo = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(__dirname, "..");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "potato-owner-"));
app.setPath("userData", dir);
app.commandLine.appendSwitch("use-fake-device-for-media-stream");
app.commandLine.appendSwitch("use-fake-ui-for-media-stream");
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
for (const name of Object.keys(process.env))
  if (/API_KEY|^POTATO_/.test(name)) delete process.env[name];
process.env.GEMINI_API_KEY = "test-only";
fs.writeFileSync(path.join(dir, "potato-sound.txt"), "off");
fs.writeFileSync(
  path.join(dir, "preferences.json"),
  JSON.stringify({
    provider: "gemini",
    models: { gemini: "gemini-4-live" },
    autoListen: false,
    automaticUpdates: false,
  }),
);
setTimeout(() => {
  console.error("Owner voice check timed out");
  process.exit(1);
}, 85000).unref();

const { VoiceId, lines, readWave } = require(path.join(repo, "app/voice-id"));
const texts = [
  ...lines,
  "Please open my calendar and show me what is planned for tomorrow.",
];
const script = `Add-Type -AssemblyName System.Speech
$f=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,'Sixteen','Mono')
$texts=[Console]::In.ReadToEnd() | ConvertFrom-Json
foreach($v in 'David','Zira'){for($i=0;$i -lt $texts.Count;$i++){
$s=[System.Speech.Synthesis.SpeechSynthesizer]::new();$s.SelectVoice("Microsoft $v Desktop")
$s.SetOutputToWaveFile((Join-Path $env:VOICES "$v$i.wav"),$f);$s.Speak($texts[$i]);$s.Dispose()}}`;
execFileSync("powershell.exe", ["-NoProfile", "-Command", script], {
  input: JSON.stringify(texts),
  env: { ...process.env, VOICES: dir },
});
const sound = (name, i) =>
  fs.readFileSync(path.join(dir, name + i + ".wav")).toString("base64");
// The app's own instance, taught before the session starts.
let owner;
VoiceId.prototype.load = function () {
  owner = this;
};

const gemini = require(path.join(repo, "app/gemini"));
let quiet = 0,
  audible = 0;
class Live extends EventEmitter {
  readyState = 1;
  bufferedAmount = 0;
  constructor() {
    super();
    setImmediate(() => this.emit("open"));
  }
  send(data) {
    const message = JSON.parse(data);
    if (message.setup)
      return this.emit("message", JSON.stringify({ setupComplete: {} }));
    const audio = message.realtimeInput?.audio;
    if (!audio) return;
    if (Buffer.from(audio.data, "base64").some((n) => n)) audible++;
    else quiet++;
  }
  close() {
    this.readyState = 3;
  }
}
gemini.Gemini = class extends gemini.Gemini {
  constructor(key, callbacks) {
    super(key, { ...callbacks, frame: async () => "" }, Live);
  }
};
const find = (name) =>
  BrowserWindow.getAllWindows().find((w) =>
    w.webContents.getURL().endsWith(name),
  );
async function until(fn) {
  for (let i = 0; i < 150; i++) {
    const result = await fn();
    if (result) return result;
    await delay(100);
  }
  throw Error(`Timeout: ${fn} quiet=${quiet} sound=${audible}`);
}
require(path.join(repo, "app/main"));
(async () => {
  const hub = await until(() => find("potato.html"));
  const bar = await until(() => find("bar.html"));
  const js = (s) => hub.webContents.executeJavaScript(s);
  const barJS = (s) => bar.webContents.executeJavaScript(s);
  await until(() =>
    js("document.getElementById('model').textContent.includes('Gemini')"),
  );
  owner.begin();
  for (let i = 0; i < lines.length; i++) {
    const { pcm, rate } = readWave(sound("David", i));
    assert.equal(await owner.learn(pcm, rate), undefined);
  }
  assert.equal(owner.on, true);
  await barJS(`
    navigator.mediaDevices.getDisplayMedia=async()=>document.createElement('canvas').captureStream(1);
    navigator.mediaDevices.getUserMedia=async()=>{
      const ac=window.ac=new AudioContext();
      const out=window.out=ac.createMediaStreamDestination();
      await ac.resume();
      return out.stream;
    };
    window.talk=async(base64)=>{
      const bytes=Uint8Array.from(atob(base64),(c)=>c.charCodeAt(0));
      const node=ac.createBufferSource();
      node.buffer=await ac.decodeAudioData(bytes.buffer);
      node.connect(out);
      node.start();
      await new Promise((done)=>node.onended=done);
    };
    true`);
  await js("teach.dialog.open && teach.dialog.close(); true");
  hub.restore();
  hub.show();
  hub.focus();
  await until(() => hub.isFocused());
  await js("document.getElementById('mic').click()");
  await until(() => quiet > 25);
  const talk = async (name) => {
    const before = audible;
    await barJS(`talk(${JSON.stringify(sound(name, lines.length))})`);
    await delay(1200);
    return audible - before;
  };
  const stranger = await talk("Zira");
  const mine = await talk("David");
  const after = await talk("Zira");
  console.log({ stranger, mine, after });
  assert.equal(stranger, 0, "Another voice reached the AI");
  assert.ok(mine > 100, "The owner's words must reach the AI");
  assert.equal(after, 0, "Another voice got in after the owner");
  console.log("OWNER VOICE PASS");
})().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
