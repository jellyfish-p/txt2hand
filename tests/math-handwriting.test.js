import test from "node:test";
import assert from "node:assert/strict";
import { handwritingCharacter } from "../src/math-handwriting.js";

test("ordinary letters and numbers use handwriting without flattening mathematical alphabets", () => {
  for (const character of "aZ09αβΓ") {
    assert.equal(
      handwritingCharacter("italic", character.codePointAt(0)).character,
      character,
    );
  }
  assert.equal(handwritingCharacter("bold", 0x78).bold, true);
  assert.equal(handwritingCharacter("double-struck", 0x52), null);
  assert.equal(handwritingCharacter("-tex-calligraphic", 0x58), null);
  assert.equal(handwritingCharacter("fraktur", 0x41), null);
  assert.equal(handwritingCharacter("normal", 0x2211), null);
  assert.equal(handwritingCharacter("normal", 0x211d), null);
  assert.equal(handwritingCharacter("italic", 0x3f5).character, "ϵ");
  assert.equal(handwritingCharacter("italic", 0x3b5).character, "ε");
  for (const invalid of [-1, NaN, Infinity, 0x110000, 0.5, "120"])
    assert.equal(handwritingCharacter("italic", invalid), null);
});
