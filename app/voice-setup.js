// The owner reads a few lines, one at a time, so Potato can learn the voice.
// Sound goes only to Potato's main process and is dropped after each line.
const teach = {
  dialog: $("teach"),
  offered: false,
  at: 0,
  step: "closed",
  run: null,
};
function teachShow(title, text, line = "") {
  $("teachTitle").textContent = title;
  $("teachText").textContent = text;
  $("teachLine").textContent = line;
  $("teachLine").hidden = !line;
}
function teachButtons(main, other) {
  for (const [id, choice] of [
    ["teachNext", main],
    ["teachLater", other],
  ]) {
    $(id).hidden = !choice;
    if (!choice) continue;
    $(id).textContent = choice[0];
    $(id).onclick = choice[1];
  }
}
function teachDots(total, done) {
  $("teachDots").replaceChildren(
    ...Array.from({ length: total }, (_, i) => {
      const dot = document.createElement("li");
      if (i < done) dot.className = "done";
      else if (i === done) dot.className = "now";
      return dot;
    }),
  );
  $("teachDots").setAttribute("aria-label", done + " of " + total + " done");
}
function teachMic(on) {
  $("teachLevel").hidden = !on;
  $("teachLevel").value = 0;
}
function stopTeachMic() {
  const { run } = teach;
  teach.run = null;
  run?.stream?.getTracks().forEach((track) => track.stop());
  run?.context?.close().catch(() => {});
  teachMic(false);
}
async function closeTeach(step = "end") {
  stopTeachMic();
  teach.step = "closed";
  if (teach.dialog.open) teach.dialog.close();
  await action("owner", { do: step });
}
function openTeach() {
  teach.offered = true;
  teach.step = "intro";
  teach.at = 0;
  const { lines } = current.owner;
  teachDots(lines.length, 0);
  teachShow(
    "Teach Potato your voice",
    "Read " +
      lines.length +
      " short lines aloud, and Potato will answer only you. Your voiceprint is encrypted on this PC. No recording is kept.",
  );
  teachButtons(
    ["Start", startTeach],
    current.owner.enrolled
      ? ["Cancel", () => closeTeach()]
      : ["Not now", () => closeTeach("skip")],
  );
  teach.dialog.showModal();
  $("teachNext").focus();
}
function teachPrompt(note = "") {
  const { lines } = current.owner;
  teachDots(lines.length, teach.at);
  teachShow(
    "Read this aloud",
    note || "Use your normal voice, at your usual distance.",
    "“" + lines[teach.at] + "”",
  );
}
function teachTrouble(text) {
  stopTeachMic();
  teach.step = "trouble";
  teachShow("Potato can’t hear you", text);
  teachButtons(["Try again", startTeach], ["Cancel", () => closeTeach()]);
}
async function startTeach() {
  stopTeachMic();
  if (!(await action("owner", { do: "begin" }))) return;
  if (!teach.dialog.open) return closeTeach();
  teach.step = "lines";
  teach.at = 0;
  teachPrompt("Waiting for the microphone…");
  teachButtons(null, ["Cancel", () => closeTeach()]);
  const run = (teach.run = { blocks: [], voiced: 0, quiet: 0 });
  const active = () => teach.run === run;
  try {
    const stream = await openMicrophoneInput(current.micDevice, active);
    if (!stream) return;
    run.stream = stream;
    stream.getAudioTracks()[0].onended = () =>
      active() && teachTrouble("The microphone was disconnected.");
    run.context = new AudioContext({ sampleRate: 16000 });
    await startMicPcm(
      run.context,
      stream,
      active,
      (data) => teachHear(run, data),
      () => teachTrouble("The microphone stopped working."),
    );
    if (!active()) return;
    teachMic(true);
    teachPrompt();
  } catch (error) {
    if (!active()) return;
    teachTrouble(
      {
        denied: "Allow microphone access for desktop apps in Windows privacy.",
        missing: "Connect a microphone, or choose another input under Voice.",
        busy: "Close other apps that use the microphone.",
      }[micIssue(error)] || "Check your microphone settings.",
    );
  }
}
// Each block is 20 ms. A line ends with a short silence.
function teachHear(run, data) {
  if (run.busy) return;
  const power = micPower(data);
  $("teachLevel").value = Math.min(100, Math.round(400 * Math.sqrt(power)));
  const loud = power > 380 / 32768;
  run.blocks.push(new Uint8Array(data.slice(0)));
  if (loud) {
    run.voiced++;
    run.quiet = 0;
  } else run.quiet++;
  if (run.voiced < 5) {
    // Keep a little from before the first word.
    if (run.blocks.length > 20) run.blocks.shift();
    if (run.quiet > 20) run.voiced = 0;
    return;
  }
  if (run.quiet >= 40 || run.blocks.length >= 500) teachLine(run);
}
async function teachLine(run) {
  run.busy = true;
  const audio = new Uint8Array(run.blocks.reduce((n, b) => n + b.length, 0));
  let offset = 0;
  for (const block of run.blocks) {
    audio.set(block, offset);
    offset += block.length;
  }
  $("teachText").textContent = "Checking…";
  let reply;
  try {
    reply = await pilot.send("owner", { do: "line", audio });
  } catch {
    reply = "Potato couldn’t check your voice. Try again.";
  }
  if (teach.run !== run) return;
  if (typeof reply === "string") return teachTrouble(reply);
  Object.assign(run, { blocks: [], voiced: 0, quiet: 0 });
  if (reply?.problem) teachPrompt(reply.problem);
  else {
    if (reply) paint(reply);
    teach.at++;
    if (teach.at >= current.owner.lines.length) return tryTeach();
    teachPrompt("Got it. Now the next one.");
  }
  run.busy = false;
}
// The real listener takes over, so this checks what will be used every day.
async function tryTeach() {
  stopTeachMic();
  teach.step = "try";
  const total = current.owner.lines.length;
  teachDots(total, total);
  teachShow("One last check", "Getting ready to listen…", "“Hey Potato”");
  teachButtons(null, ["Skip this check", () => closeTeach()]);
  await action("owner", { do: "try" });
}
function teachPaint(d) {
  const { owner } = d;
  if (!owner) return;
  // Asked for from Settings.
  if (d.kind === "teach" && !teach.dialog.open) openTeach();
  $("ownerCard").hidden = !owner.supported;
  $("ownerOnly").checked = owner.on;
  $("ownerOnly").disabled = !!d.active || (!owner.enrolled && !owner.broken);
  $("ownerTeach").textContent = owner.enrolled
    ? "Teach it again"
    : "Teach Potato your voice";
  $("ownerForget").hidden = !owner.enrolled && !owner.broken;
  $("ownerInfo").textContent = owner.broken
    ? "Your voiceprint can’t be read, so Potato ignores every voice. Teach it again, or turn this off."
    : owner.on
      ? "On. Potato ignores other voices. Delete still stops it for anyone."
      : owner.enrolled
        ? "Off. Potato answers anyone."
        : "Potato answers anyone until it learns your voice.";
  if (teach.step === "try") {
    if (owner.trial === "ready")
      $("teachText").textContent = "Say this once more.";
    if (owner.trial === "again")
      $("teachText").textContent = "Almost. Say it again, a little closer.";
    if (owner.trial === "failed")
      $("teachText").textContent =
        "Potato learned your voice, but Hey Potato couldn’t start. Check Windows English (US) speech.";
    if (owner.trial === "done") {
      teach.step = "done";
      teachShow("Potato knows your voice", "From now on it answers only you.");
      teachButtons(["Done", () => closeTeach()], null);
    }
  }
  // Ask once Potato is set up, and only while the person is looking at it.
  if (
    owner.offer &&
    !teach.offered &&
    (d.configured || d.wake !== "off") &&
    !d.active &&
    !d.settingUp &&
    !document.querySelector("dialog[open]") &&
    document.hasFocus()
  )
    openTeach();
}
teach.dialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeTeach();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && teach.step === "lines")
    teachTrouble("Keep Potato open while you read the lines.");
});
window.addEventListener("pagehide", stopTeachMic);
window.addEventListener("focus", () => action("state"));
$("ownerTeach").onclick = openTeach;
$("ownerOnly").onchange = async () => {
  if (!(await action("owner", { do: $("ownerOnly").checked ? "on" : "off" })))
    await action("state");
};
$("ownerForget").onclick = async () => {
  if (await action("owner", { do: "forget" })) toast("Voiceprint deleted.");
};
