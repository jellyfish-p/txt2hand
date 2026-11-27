import test from "node:test";
import assert from "node:assert/strict";
import { createPreviewTask } from "../src/preview-task.js";

test("editing invalidates a preview before the replacement debounce starts", () => {
  const preview = createPreviewTask();
  const old = preview.start();
  preview.cancel();
  assert.equal(old.signal.aborted, true);
  assert.equal(old.isCurrent(), false);
  const replacement = preview.start();
  assert.equal(replacement.signal.aborted, false);
  assert.equal(replacement.isCurrent(), true);
});

test("late completion of replaced work cannot commit over the current preview", async () => {
  const preview = createPreviewTask();
  const committed = [];
  let completeOld;
  const pending = new Promise((resolve) => { completeOld = resolve; });
  const old = preview.start();
  const oldWork = pending.then(() => {
    if (old.isCurrent()) committed.push("old");
  });
  const current = preview.start();
  if (current.isCurrent()) committed.push("current");
  completeOld();
  await oldWork;
  assert.deepEqual(committed, ["current"]);
  assert.equal(old.signal.aborted, true);
});
