// Speaks text in a copied voice, away from the main thread. Nothing here
// touches the network or writes a file.
const { parentPort, workerData } = require("node:worker_threads");
const { OfflineTts } = require("sherpa-onnx-node");

const { files, threads } = workerData;
const tts = new OfflineTts({
  model: {
    pocket: files,
    numThreads: threads,
    debug: false,
    provider: "cpu",
  },
  maxNumSentences: 1,
});
parentPort.on("message", ({ id, text, clip, rate }) => {
  try {
    const { samples, sampleRate } = tts.generate({
      text,
      // Electron doesn't allow buffers that live outside its own memory.
      enableExternalBuffer: false,
      generationConfig: {
        referenceAudio: clip,
        referenceSampleRate: rate,
        numSteps: 5,
        speed: 1,
        extra: { max_reference_audio_len: 30 },
      },
    });
    parentPort.postMessage({ id, samples, rate: sampleRate });
  } catch (error) {
    parentPort.postMessage({ id, error: String(error?.message || error) });
  }
});
