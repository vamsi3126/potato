const test = require("node:test");
const assert = require("node:assert/strict");
const { selfMove } = require("../app/self-move");
const { desktopRequest } = require("../app/desktop-voice");

test("Potato understands where it should go", () => {
  const said = {
    "move left": { x: "left" },
    "Move to the left.": { x: "left" },
    "go to the right side": { x: "right" },
    "Potato, move to the right": { x: "right" },
    "hey potato move yourself to the left side please": { x: "left" },
    "go to the middle right": { x: "right", y: "middle" },
    "move to the right middle": { x: "right", y: "middle" },
    "move potato to the bottom left": { x: "left", y: "bottom" },
    "go to the top right corner": { x: "right", y: "top" },
    "move to the bottom middle": { x: "middle", y: "bottom" },
    "move to the right corner": { x: "right", y: "near" },
    "come back to the middle": { x: "middle" },
    "go to the center of the screen": { x: "middle", y: "middle" },
    "potato go to the top": { y: "top" },
    "move to the bottom": { y: "bottom" },
    "move aside": { x: "aside" },
    "get out of the way": { x: "aside" },
    "go back to your place": { x: "middle", y: "top" },
    "left side mein jao": { x: "left" },
    "side ho jao": { x: "aside" },
    "beech mein aao": { x: "middle" },
    "potato upar jao": { y: "top" },
    "दाएं जाओ": { x: "right" },
    "साइड में जाओ": { x: "aside" },
    "बीच में आओ": { x: "middle" },
  };
  for (const [text, where] of Object.entries(said))
    for (const platform of ["win32", "darwin"])
      assert.deepEqual(
        desktopRequest(text, platform),
        { kind: "move_potato", ...where },
        text,
      );
});
test("moving anything else keeps its own meaning", () => {
  for (const text of [
    "move this window left",
    "move chrome to the left",
    "move the tab to the right",
    "move file to the left folder",
    "move the mouse to the left",
    "go to the top",
    "go to the bottom of the page",
    "neeche jao",
    "scroll to the top",
    "don't move left",
    "type move left",
    "left",
    "turn left",
    "move left and open chrome",
    "chrome ko left mein lagao",
    "move to the top left bottom",
    "go to the left tab",
    "move to the next middle",
    undefined,
  ])
    assert.notEqual(desktopRequest(text, "win32")?.kind, "move_potato", text);
  assert.equal(selfMove("move middle middle"), undefined);
});
