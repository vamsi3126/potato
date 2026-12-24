const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// The scripts of a page share one scope. A name declared twice stops the
// whole second script, which tests of a single file can't notice.
test("scripts on the same page never declare the same name", () => {
  const folder = path.join(__dirname, "../app");
  for (const page of fs.readdirSync(folder)) {
    if (!page.endsWith(".html")) continue;
    const html = fs.readFileSync(path.join(folder, page), "utf8");
    const names = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
    if (!names.length) continue;
    const together = names
      .map((name) => fs.readFileSync(path.join(folder, name), "utf8"))
      .join("\n;\n");
    assert.doesNotThrow(
      () => new vm.Script(together, { filename: page }),
      page + " loads " + names.join(", "),
    );
  }
});
