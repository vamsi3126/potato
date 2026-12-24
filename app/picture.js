// Makes a picture from a description with Google's image models. Nothing is
// asked for twice: every picture costs the owner of the key a little.
const models = [
  "gemini-nano-banana-3",
  "gemini-nano-banana-2.1",
  "gemini-3.1-flash-image",
];
const kinds = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};
// Without access through the key, the website can still make it.
const website =
  " Nothing was made. Make it on the website instead, without asking: open gemini, type the description in its box starting with Create an image, press enter, and wait until the picture is there.";

async function createPicture({ prompt, source, key, signal }, request = fetch) {
  if (!key) throw Error("There is no Google key for pictures." + website);
  const body = JSON.stringify({
    contents: [
      {
        role: "user",
        parts: [
          ...(source
            ? [
                {
                  inlineData: {
                    mimeType: source.type,
                    data: source.bytes.toString("base64"),
                  },
                },
              ]
            : []),
          { text: (source ? "" : "Create an image: ") + prompt },
        ],
      },
    ],
  });
  let response;
  for (const model of models) {
    response = await request(
      "https://generativelanguage.googleapis.com/v1/models/" +
        model +
        ":generateContent",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body,
        redirect: "error",
        signal,
      },
    ).catch((error) => {
      if (signal?.aborted) throw error;
      throw Error("Google couldn't be reached. No picture was made.");
    });
    // Only a model that this key doesn't have leads to the next one.
    if (response.status !== 404) break;
    response.body?.cancel?.().catch(() => {});
  }
  if ([401, 402, 403, 404, 429].includes(response.status)) {
    response.body?.cancel?.().catch(() => {});
    throw Error("This Google key can't make pictures right now." + website);
  }
  if (!response.ok) {
    response.body?.cancel?.().catch(() => {});
    throw Error(
      "Google couldn't make the picture (error " + response.status + ").",
    );
  }
  const answer = await response.json();
  const parts = answer.candidates?.[0]?.content?.parts || [];
  // Drafts are marked as thoughts. The last picture is the finished one.
  const image = parts.findLast((p) => p.inlineData?.data && !p.thought);
  const type = kinds[image?.inlineData.mimeType];
  if (!type) {
    const why = parts
      .filter((p) => p.text && !p.thought)
      .map((p) => p.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 300);
    throw Error(
      "Google made no picture" +
        (why ? ". It said: " + why : " of that. Tell the user."),
    );
  }
  return {
    bytes: Buffer.from(image.inlineData.data, "base64"),
    type,
    mime: image.inlineData.mimeType,
  };
}
// "A red cat on a bike!" becomes "a-red-cat-on-a-bike".
function pictureName(prompt) {
  const words = prompt
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .slice(0, 6)
    .join("-")
    .slice(0, 48);
  return words || "picture";
}
module.exports = { createPicture, pictureName, models };
