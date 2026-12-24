// The voices Potato can answer with. Gemini Live speaks with one of Google's
// voices and a manner of speaking. Everywhere else the closest Windows voice
// is used. `tempo` plays a voice faster and so higher, or slower and lower.
const voices = {
  lady: {
    title: "Young lady",
    detail: "Warm and friendly",
    live: "Leda",
    tempo: 1,
    manner: "a warm, friendly young woman",
    windows: { name: "Zira", pitch: "+0%", rate: "+0%" },
  },
  boy: {
    title: "Boy",
    detail: "Bright and cheerful",
    live: "Puck",
    tempo: 1.12,
    manner: "a cheerful, curious boy. Speak at an unhurried pace",
    windows: { name: "David", pitch: "+45%", rate: "+5%" },
  },
  cat: {
    title: "Cat",
    detail: "High and playful, with a little meow",
    live: "Leda",
    tempo: 1.28,
    manner:
      "a playful talking cat with a light, purring voice. Speak slowly, and add one short “meow” to a reply now and then. Every word must stay easy to understand",
    windows: { name: "Zira", pitch: "+70%", rate: "+0%" },
  },
  senior: {
    title: "Senior man",
    detail: "Indian accent, slow and clear",
    live: "Algenib",
    tempo: 0.96,
    accent: "en-IN",
    manner:
      "a kind, wise older Indian man with a natural Indian English accent. Speak slowly and pronounce every word clearly",
    windows: { name: "David", pitch: "-15%", rate: "-25%" },
  },
};
const chosen = (id) => (Object.hasOwn(voices, id) ? id : "lady");
const manner = (id) =>
  `\nYour voice: speak as ${voices[chosen(id)].manner}. This changes only how you sound, never what you do or how careful you are.`;

// Older Live models choose the accent themselves and refuse this setting.
const takesAccent = (model) =>
  /^gemini-(?:live-1|4-live|3\.8-live)/.test(model);
function speechConfig(id, model) {
  const { live, accent } = voices[chosen(id)];
  return {
    voiceConfig: { prebuiltVoiceConfig: { voiceName: live } },
    ...(accent && takesAccent(model) ? { languageCode: accent } : {}),
  };
}
module.exports = { voices, chosen, manner, speechConfig };
