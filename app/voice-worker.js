// Turns speech into a voiceprint, away from the main thread. Nothing here
// touches the network or writes a file.
const { parentPort, workerData } = require("node:worker_threads");
const { SpeakerEmbeddingExtractor } = require("sherpa-onnx-node");

const extractor = new SpeakerEmbeddingExtractor({
  model: workerData.model,
  numThreads: 1,
  debug: false,
  provider: "cpu",
});
parentPort.on("message", ({ id, samples, rate }) => {
  try {
    const stream = extractor.createStream();
    stream.acceptWaveform({ samples, sampleRate: rate });
    stream.inputFinished();
    // Electron doesn't allow buffers that live outside its own memory.
    const print = Array.from(extractor.compute(stream, false));
    parentPort.postMessage({ id, print });
  } catch (error) {
    parentPort.postMessage({ id, error: String(error?.message || error) });
  }
});
