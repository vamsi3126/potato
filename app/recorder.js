// Records the screen with sound until somebody stops it. It has a window of
// its own, so the end of a task or a conversation doesn't cut the video short.
// The video goes to the disk piece by piece and never leaves this computer.
const fs = require("node:fs/promises");
const path = require("node:path");

const size = { width: 268, height: 56 };
// Stop while there is still room to finish the file.
const reserve = 500 * 1024 * 1024;
const longest = 4 * 60 * 60;

function stamp(date) {
  const two = (n) => String(n).padStart(2, "0");
  return (
    [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join(
      "-",
    ) +
    " " +
    [two(date.getHours()), two(date.getMinutes()), two(date.getSeconds())].join(
      ".",
    )
  );
}

class Recorder {
  constructor({
    folder,
    open,
    ipc,
    finished = () => {},
    changed = () => {},
    awake = () => () => {},
    free = async (dir) => {
      const { bavail, bsize } = await fs.statfs(dir);
      return bavail * bsize;
    },
  }) {
    Object.assign(this, { folder, open, finished, changed, awake, free });
    this.current = null;
    const from = (event) =>
      this.current?.win &&
      !this.current.win.isDestroyed() &&
      event.sender === this.current.win.webContents;
    ipc.handle("recorder:ready", (event) =>
      from(event) ? this.current.options : null,
    );
    ipc.handle("recorder:started", async (event, type) => {
      if (from(event)) return this.begin(type);
    });
    ipc.handle("recorder:chunk", async (event, bytes) => {
      if (from(event)) await this.write(bytes);
    });
    ipc.on("recorder:stop", (event) => {
      if (from(event)) this.stop().catch(() => {});
    });
    ipc.on("recorder:done", (event, problem) => {
      if (from(event)) this.end(this.current, problem);
    });
  }
  get active() {
    return !!this.current;
  }
  // When the running recording began, or null.
  get since() {
    return this.current?.since || null;
  }
  // Whether this page may capture the screen and hear the computer.
  owns(frame) {
    const win = this.current?.win;
    return !!win && !win.isDestroyed() && frame === win.webContents.mainFrame;
  }
  // Resolves once the recording really runs.
  start({ seconds, microphone = "" } = {}) {
    if (this.current)
      return Promise.reject(Error("The screen is already being recorded"));
    const job = { options: { seconds, microphone }, bytes: 0, written: 0 };
    this.current = job;
    job.running = new Promise((resolve, reject) => {
      job.resolve = resolve;
      job.reject = reject;
    });
    // Nobody may be waiting for the start any more when it fails.
    job.running.catch(() => {});
    job.saved = new Promise((resolve) => (job.settle = resolve));
    job.timer = setTimeout(
      () => this.end(job, "The recording could not start"),
      15000,
    );
    try {
      job.win = this.open(size);
      job.win.on("closed", () =>
        this.end(job, job.stopping ? "" : "The recording window was closed"),
      );
    } catch (error) {
      this.end(job, error.message);
    }
    return job.running;
  }
  async begin(type) {
    const job = this.current;
    const dir = this.folder();
    await fs.mkdir(dir, { recursive: true });
    job.dir = dir;
    job.file = path.join(
      dir,
      "Potato recording " +
        stamp(new Date()) +
        (/mp4/.test(type) ? ".mp4" : ".webm"),
    );
    // Never replace a file that is there already.
    job.handle = await fs.open(job.file, "wx", 0o600);
    if (job.ended) return this.close(job);
    clearTimeout(job.timer);
    job.release = this.awake();
    job.since = Date.now();
    job.resolve();
    this.changed();
  }
  async write(bytes) {
    const job = this.current;
    if (!job?.handle || job.ended) return;
    const data = Buffer.from(bytes);
    try {
      await job.handle.appendFile(data);
      job.bytes += data.length;
      if (++job.written % 10 === 1 && (await this.free(job.dir)) < reserve) {
        job.note = "The disk is almost full, so the recording was stopped.";
        this.stop().catch(() => {});
      }
    } catch {
      this.end(job, "The video could not be written to the disk");
    }
  }
  // Resolves with the finished file.
  async stop() {
    const job = this.current;
    if (!job) throw Error("Nothing is being recorded");
    if (!job.stopping) {
      job.stopping = true;
      if (job.win && !job.win.isDestroyed())
        job.win.webContents.send("recorder:stop");
      // A page that no longer answers must not keep the file open.
      job.timer = setTimeout(() => this.end(job, ""), 8000);
    }
    return job.saved;
  }
  async close(job) {
    const { handle } = job;
    job.handle = null;
    await handle?.close().catch(() => {});
    if (job.file && !job.bytes) {
      await fs.rm(job.file, { force: true }).catch(() => {});
      job.file = null;
    }
  }
  async end(job, problem = "") {
    if (job.ended) return;
    job.ended = true;
    clearTimeout(job.timer);
    job.release?.();
    await this.close(job);
    if (this.current === job) this.current = null;
    this.changed();
    if (job.win && !job.win.isDestroyed()) job.win.destroy();
    job.reject(Error(problem || "The recording was stopped"));
    const result = { file: job.file || null, problem, note: job.note || "" };
    job.settle(result);
    this.finished(result);
  }
}
module.exports = { Recorder, longest, stamp };
