// Runs in a window nobody sees. It opens the chosen clips and songs one by one
// and measures them. Nothing leaves this computer and nothing is changed.
const { beats } = clipPlan;
let job;
const source = (n) => "clip://file/" + job.token + "/" + n;
function within(promise, ms, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, no) => (timer = setTimeout(() => no(Error(message)), ms))),
  ]).finally(() => clearTimeout(timer));
}
const once = (target, good) =>
  new Promise((yes, no) => {
    target.addEventListener(good, () => yes(), { once: true });
    target.addEventListener("error", () => no(Error("unreadable")), {
      once: true,
    });
  });

async function openClip(n, photo) {
  if (photo) {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = source(n);
    await within(image.decode(), 15000, "too slow");
    return image;
  }
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.preload = "auto";
  video.playsInline = true;
  video.src = source(n);
  await within(once(video, "loadeddata"), 15000, "too slow");
  return video;
}
function closeClip(media) {
  if (media?.tagName !== "VIDEO") return;
  media.pause();
  media.removeAttribute("src");
  media.load();
}
async function seek(video, at) {
  if (Math.abs(video.currentTime - at) < 0.01 && video.readyState >= 2) return;
  const ready = once(video, "seeked");
  video.currentTime = at;
  await within(ready, 8000, "too slow");
}
const sizeOf = (media) => ({
  width: media.videoWidth || media.naturalWidth,
  height: media.videoHeight || media.naturalHeight,
});

// Light, color, sharpness and movement from a small copy of a frame.
const probe = new OffscreenCanvas(96, 54).getContext("2d", {
  willReadFrequently: true,
});
function measure(media, before) {
  probe.drawImage(media, 0, 0, 96, 54);
  const { data } = probe.getImageData(0, 0, 96, 54);
  const gray = new Float32Array(96 * 54);
  const color = [0, 0, 0];
  for (let i = 0; i < gray.length; i++) {
    for (let c = 0; c < 3; c++) color[c] += data[i * 4 + c] / 255 / gray.length;
    gray[i] =
      (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) /
      255;
  }
  let sharp = 0;
  let motion = 0;
  let light = 0;
  for (let y = 1; y < 53; y++)
    for (let x = 1; x < 95; x++) {
      const i = y * 96 + x;
      sharp +=
        (4 * gray[i] -
          gray[i - 1] -
          gray[i + 1] -
          gray[i - 96] -
          gray[i + 96]) **
        2;
    }
  for (let i = 0; i < gray.length; i++) {
    light += gray[i] / gray.length;
    if (before) motion += Math.abs(gray[i] - before[i]) / gray.length;
  }
  return { gray, color, light, sharp: sharp / gray.length, motion };
}
async function lookAt(entry) {
  const media = await openClip(entry.n, entry.photo);
  try {
    const size = sizeOf(media);
    if (!size.width) throw Error("no picture");
    const length = entry.photo ? 0 : media.duration;
    if (!entry.photo && !Number.isFinite(length)) throw Error("no length");
    const count = entry.photo ? 1 : length < 3 ? 3 : length < 20 ? 6 : 9;
    const found = [];
    const color = [0, 0, 0];
    for (let i = 0; i < count; i++) {
      const at = entry.photo ? 0 : ((i + 0.5) * length) / count;
      let earlier;
      if (!entry.photo) {
        await seek(media, Math.max(0, at - 0.2));
        earlier = measure(media).gray;
        await seek(media, at);
      }
      const seen = measure(media, earlier);
      seen.color.forEach((v, c) => (color[c] += v / count));
      found.push({
        at,
        light: seen.light,
        sharp: seen.sharp,
        motion: seen.motion,
      });
    }
    return {
      n: entry.n,
      photo: entry.photo,
      ...size,
      length,
      color,
      looks: found,
    };
  } finally {
    closeClip(media);
  }
}
async function listen(n) {
  const bytes = await (await fetch(source(n))).arrayBuffer();
  const context = new OfflineAudioContext(1, 1, 11025);
  const sound = await context.decodeAudioData(bytes);
  const wave = sound.getChannelData(0);
  return { length: sound.duration, ...beats(wave, sound.sampleRate) };
}
async function look() {
  const clips = [];
  const broken = [];
  for (const entry of job.clips) {
    try {
      clips.push(await lookAt(entry));
    } catch {
      broken.push(entry.n);
    }
  }
  const songs = [];
  for (const entry of job.songs) {
    try {
      songs.push({ n: entry.n, ...(await within(listen(entry.n), 30000, "")) });
    } catch {
      broken.push(entry.n);
    }
  }
  return { clips, songs, broken };
}
clips.job().then(async (next) => {
  if (!next) return;
  job = next;
  clips.done(await look());
});
