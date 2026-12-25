// What is worth using in the person's clips: the best moments of each, the beat
// of the music, and a first cut list that lands on it. Only sums, no files.
(function () {
  const longest = 600;
  const most = 80;
  const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
  const round = (n) => Math.round(n * 1000) / 1000;

  // Beats per minute and where the first beat falls, from a mono waveform.
  // The loudness jumps are compared with themselves at every likely distance.
  function beats(samples, rate) {
    const hop = Math.round(rate / 100);
    const size = Math.floor(Math.min(samples.length, rate * 120) / hop);
    const jumps = new Float32Array(Math.max(0, size));
    let before = 0;
    for (let i = 0; i < size; i++) {
      let sum = 0;
      for (let j = i * hop; j < (i + 1) * hop; j++) sum += samples[j] ** 2;
      const loud = Math.log(1e-6 + Math.sqrt(sum / hop));
      if (i) jumps[i] = Math.max(0, loud - before);
      before = loud;
    }
    // A steady tone only trembles. A beat is a real jump in loudness.
    if (size < 400 || jumps.reduce((a, b) => Math.max(a, b), 0) < 0.3)
      return null;
    let mean = 0;
    for (const v of jumps) mean += v / size;
    for (let i = 0; i < size; i++) jumps[i] = Math.max(0, jumps[i] - mean);
    const score = (lag) => {
      let sum = 0;
      const low = Math.floor(lag);
      const part = lag - low;
      for (let i = 0; i + low + 1 < size; i++)
        sum +=
          jumps[i] * (jumps[i + low] * (1 - part) + jumps[i + low + 1] * part);
      return sum / (size - lag);
    };
    let best = { value: 0 };
    let zero = 0;
    for (const v of jumps) zero += (v * v) / size;
    for (let bpm = 70; bpm <= 175; bpm += 0.5) {
      const lag = 6000 / bpm;
      // Two and four beats on count too. A usual tempo wins over its double.
      const value =
        (score(lag) + 0.5 * score(lag * 2) + 0.25 * score(lag * 4)) *
        Math.exp(-0.5 * (Math.log2(bpm / 118) / 0.8) ** 2);
      if (value > best.value) best = { value, bpm, lag };
    }
    // Speech or a held note has no beat to cut on.
    if (!best.bpm || best.value < zero * 0.12) return null;
    // A small error adds up over a whole song. Many beats apart shows it.
    let fine = { value: -1, lag: best.lag };
    for (let bpm = best.bpm - 1; bpm <= best.bpm + 1; bpm += 0.05) {
      const lag = 6000 / bpm;
      const value = [8, 12, 16].reduce(
        (sum, n) => sum + (lag * n < size / 2 ? score(lag * n) : 0),
        score(lag),
      );
      if (value > fine.value) fine = { value, lag, bpm };
    }
    best = { ...best, ...fine };
    let first = { value: -1, at: 0 };
    for (let at = 0; at < best.lag; at++) {
      let value = 0;
      for (let i = at; i < size; i += best.lag)
        value += jumps[Math.round(i)] || 0;
      if (value > first.value) first = { value, at };
    }
    return {
      bpm: best.bpm,
      first: round(first.at / 100),
      beat: round(best.lag / 100),
    };
  }

  // The best stretch of a clip from looks taken along it: sharp, well lit and
  // with something going on, but not a shake.
  function rate(look, all) {
    const top = Math.max(1e-6, ...all.map((l) => l.sharp));
    const light = 1 - clamp(Math.abs(look.light - 0.5) - 0.2, 0, 0.3) / 0.3;
    const move = look.motion > 0.3 ? 0.35 : Math.min(1, 0.45 + look.motion * 5);
    return round((look.sharp / top) * 0.45 + light * 0.3 + move * 0.25);
  }
  function moments(clip) {
    if (clip.photo) return [{ at: 0, score: 0.6 }];
    return clip.looks
      .map((l) => ({ at: l.at, score: rate(l, clip.looks) }))
      .sort((a, b) => b.score - a.score || a.at - b.at);
  }

  // An edit without anyone saying what goes where: every clip in order, its
  // best part, each cut on a beat, faster in the middle than at both ends.
  function compose(clips, { length, beat, pace } = {}) {
    const usable = clips.filter((c) => c.photo || c.length >= 0.4);
    if (!usable.length) return [];
    const step = beat || 0.5;
    const usual = { slow: 4, normal: 2.4, fast: 1.2 }[pace] || 2.4;
    const shot = Math.max(1, Math.round(usual / step)) * step;
    const all = usable.reduce((n, c) => n + (c.photo ? 4 : c.length), 0);
    const wanted = clamp(
      length || Math.min(60, usable.length * shot * 1.5),
      2,
      longest,
    );
    const target = Math.min(wanted, Math.max(all, step));
    const cuts = [];
    const used = new Map(usable.map((c) => [c.n, []]));
    let now = 0;
    for (
      let round_ = 0;
      now < target - 0.3 && cuts.length < most && round_ < 40;
      round_++
    ) {
      let added = false;
      for (const clip of usable) {
        if (now >= target - 0.3 || cuts.length >= most) break;
        const edge = !cuts.length || target - now < shot * 1.6;
        let long = Math.min(edge ? shot * 1.5 : shot, target - now);
        long = Math.max(step, Math.round(long / step) * step);
        if (clip.photo) {
          if (round_ > 1) continue;
          cuts.push({ n: clip.n, from: 0, to: round(long) });
        } else {
          if (long > clip.length)
            long = Math.floor(clip.length / step) * step || clip.length;
          const taken = used.get(clip.n);
          const spot = moments(clip)
            .map(({ at }) => clamp(at - long / 2, 0, clip.length - long))
            .find((from) =>
              taken.every(
                ([a, b]) => from >= b - 0.05 || from + long <= a + 0.05,
              ),
            );
          if (spot === undefined) continue;
          taken.push([spot, spot + long]);
          cuts.push({ n: clip.n, from: round(spot), to: round(spot + long) });
        }
        now += long;
        added = true;
      }
      if (!added) break;
    }
    return cuts;
  }

  const parts = { beats, moments, compose };
  if (typeof module === "object") module.exports = parts;
  else window.clipPlan = parts;
})();
