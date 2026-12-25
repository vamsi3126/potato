// Runs in the recorder's own window. MP4 opens in every editor; WebM is only
// for a computer that can't write MP4.
const $ = (id) => document.getElementById(id);
const types = [
  "video/mp4;codecs=avc1.640028,mp4a.40.2",
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/webm;codecs=vp8,opus",
];
const open = [];
let machine, context, clock, saving;
let stopped = false;

function clean() {
  clearInterval(clock);
  for (const stream of open.splice(0))
    for (const track of stream.getTracks()) track.stop();
  context?.close().catch(() => {});
}
function stop() {
  if (stopped) return;
  stopped = true;
  $("stop").disabled = true;
  $("stop").textContent = "Saving";
  if (machine?.state === "recording") machine.stop();
  else {
    clean();
    recorder.done("");
  }
}
function fail(message) {
  stopped = true;
  clean();
  recorder.done(message);
}
async function microphone(id) {
  const echo = { echoCancellation: false, noiseSuppression: true };
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: id ? { ...echo, deviceId: { exact: id } } : echo,
    });
  } catch {
    // Without a microphone the screen and its sound are still worth keeping.
    return null;
  }
}
// One sound track with the computer and the person speaking.
function mix(streams) {
  const heard = streams.filter((s) => s?.getAudioTracks().length);
  if (!heard.length) return [];
  context = new AudioContext({ sampleRate: 48000 });
  const out = context.createMediaStreamDestination();
  for (const stream of heard)
    context
      .createMediaStreamSource(new MediaStream(stream.getAudioTracks()))
      .connect(out);
  return out.stream.getAudioTracks();
}
async function start() {
  const options = await recorder.ready();
  if (!options) return;
  const screen = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 30 },
    audio: true,
  });
  open.push(screen);
  const mic = await microphone(options.microphone);
  if (mic) open.push(mic);
  if (stopped) return clean();
  const [picture] = screen.getVideoTracks();
  const sound = mix([screen, mic]);
  await context?.resume();
  const type = types.find((t) => MediaRecorder.isTypeSupported(t));
  machine = new MediaRecorder(new MediaStream([picture, ...sound]), {
    mimeType: type,
    videoBitsPerSecond: 5e6,
    audioBitsPerSecond: 160e3,
  });
  await recorder.started(type);
  if (stopped) return fail("");
  // Pieces are written one after another, in order.
  saving = Promise.resolve();
  machine.ondataavailable = ({ data }) => {
    if (data.size)
      saving = saving.then(async () =>
        recorder.chunk(await data.arrayBuffer()),
      );
  };
  machine.onerror = () => {
    stop();
  };
  machine.onstop = async () => {
    stopped = true;
    clean();
    await saving.catch(() => {});
    recorder.done("");
  };
  // Another display was plugged in, or Windows ended the capture.
  picture.onended = stop;
  machine.start(1000);
  const began = performance.now();
  $("sound").textContent = [
    screen.getAudioTracks().length && "sound",
    mic && "mic",
  ]
    .filter(Boolean)
    .join(" + ");
  const tick = () => {
    const now = Math.floor((performance.now() - began) / 1000);
    const two = (n) => String(n).padStart(2, "0");
    const hours = Math.floor(now / 3600);
    const minutes = Math.floor(now / 60) % 60;
    $("time").textContent =
      (hours ? hours + ":" + two(minutes) : minutes) + ":" + two(now % 60);
    if (options.seconds && now >= options.seconds) stop();
  };
  clock = setInterval(tick, 250);
}
$("stop").onclick = () => recorder.stop();
recorder.onStop(stop);
start().catch((error) => {
  console.warn("Recording failed to start:", error?.name, error?.message);
  fail(
    error?.name === "NotAllowedError"
      ? "The screen could not be recorded"
      : "The recording could not start",
  );
});
