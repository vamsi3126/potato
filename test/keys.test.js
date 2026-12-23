const test = require("node:test");
const assert = require("node:assert/strict");
const { savedKeys, savedKey } = require("../app/providers");

const storage = {
  decryptString: (b) => {
    const text = b.toString();
    if (text === "broken") throw Error("locked");
    return text;
  },
};
const lock = (text) => Buffer.from(text).toString("base64");
test("the keys list names each key once, with its date, and never the key", () => {
  const config = {
    geminiSecret: lock("not-a-real-key-ABCD"),
    secret: lock("another-pretend-key-WXYZ"),
    deepseekSecret: lock("broken"),
    keyDates: { geminiSecret: 1780000000000 },
  };
  const list = savedKeys(config, storage, {}, "gemini");
  assert.deepEqual(
    list.map((k) => [k.name, k.ending, k.added, k.used]),
    [
      ["OpenAI", "WXYZ", null, false],
      ["Google Gemini", "ABCD", 1780000000000, true],
      ["DeepSeek", "", null, false],
    ],
  );
  assert.doesNotMatch(JSON.stringify(list), /pretend|not-a-real/);
  assert.equal(
    savedKey("geminiSecret", config, storage, {}, "gemini"),
    "not-a-real-key-ABCD",
  );
  assert.equal(savedKey("shareDesktop", config, storage, {}), "");
});
test("a key from Windows settings says so and has no date", () => {
  const [key] = savedKeys(
    { keyDates: { geminiSecret: 5 } },
    storage,
    { GEMINI_API_KEY: "pretend-variable-key-1234" },
    "google",
  );
  assert.equal(key.from, "GEMINI_API_KEY");
  assert.equal(key.added, null);
  assert.equal(key.ending, "1234");
});
