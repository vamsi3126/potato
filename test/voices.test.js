const test = require("node:test");
const assert = require("node:assert/strict");
const { voices, chosen, manner, speechConfig } = require("../app/voices");
const { google, router } = require("../app/gemini-wire");
const { setOption } = require("../app/options");
const { liveModels } = require("../app/providers");
const { tables } = require("../app/i18n");

test("the young lady answers until another voice is chosen", () => {
  assert.equal(Object.keys(voices)[0], "lady");
  for (const id of [undefined, "", "robot", "__proto__", "constructor"])
    assert.equal(chosen(id), "lady");
  assert.equal(setOption({}, "outputVoice", "cat").outputVoice, "cat");
  for (const id of ["robot", "__proto__", 1, null, ["cat"]])
    assert.throws(() => setOption({}, "outputVoice", id));
});

test("Gemini Live gets the chosen voice, its manner and its accent", () => {
  for (const model of liveModels.gemini)
    for (const id of Object.keys(voices)) {
      const { setup } = google("key", model, "Be brief.", id).setup();
      assert.deepEqual(setup.generationConfig.speechConfig, {
        ...speechConfig(id, model),
      });
      const [{ text }] = setup.systemInstruction.parts;
      assert.ok(text.includes("Be brief.") && text.endsWith(manner(id)));
    }
  assert.equal(speechConfig("senior", "gemini-live-1").languageCode, "en-IN");
  // Older models end the session when they are given a language.
  assert.equal(
    speechConfig("senior", "gemini-2.5-flash-native-audio-latest").languageCode,
    undefined,
  );
  assert.equal(speechConfig("lady", "gemini-live-1").languageCode, undefined);
  assert.ok(
    router("k", "m", "", "boy").setup().session.instructions.includes("boy"),
  );
});

test("each voice is translated and safe to hand to Windows", () => {
  for (const voice of Object.values(voices)) {
    for (const table of Object.values(tables))
      for (const text of [voice.title, voice.detail])
        assert.ok(Object.hasOwn(table, text), text);
    assert.match(voice.windows.name, /^[A-Za-z]+$/);
    assert.match(voice.windows.pitch, /^[+-]\d+%$/);
    assert.match(voice.windows.rate, /^[+-]\d+%$/);
    assert.ok(voice.tempo > 0.8 && voice.tempo < 1.5);
  }
});
