import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("controller auto-continues after a passing story instead of pausing", async () => {
  const app = await readFile("views/ralph-loop/src/App.vue", "utf8");

  assert.doesNotMatch(app, /status paused when this story is verified/);
  assert.doesNotMatch(app, /allStoriesPassed\(\) \? "done" : "paused"/);
  assert.match(app, /await runOneIteration\(\);/);
});

test("controller launches sessions in the background to avoid locking the main session view", async () => {
  const app = await readFile("views/ralph-loop/src/App.vue", "utf8");

  assert.doesNotMatch(app, /show: true/);
  assert.match(app, /show: false/);
  assert.match(app, /:disabled="busy \|\| !state\.sessionId"/);
});

test("controller marks unavailable verification as blocked from progress fallback", async () => {
  const app = await readFile("views/ralph-loop/src/App.vue", "utf8");

  assert.match(app, /currentRunProgressLooksBlocked/);
  assert.match(app, /state\.value\.status = "blocked"/);
});

test("controller does not launch another session while a story run is in flight", async () => {
  const app = await readFile("views/ralph-loop/src/App.vue", "utf8");

  assert.match(app, /hasInFlightRunForStory/);
  assert.match(app, /if \(await hasInFlightRunForStory\(state\.value\.currentStory\)\) \{/);
  assert.match(app, /return;/);
});

test("pause stops polling instead of only changing state", async () => {
  const app = await readFile("views/ralph-loop/src/App.vue", "utf8");
  const pauseBody = app.match(/async function pauseLoop\(\) \{[\s\S]*?\n\}/)?.[0] ?? "";

  assert.match(pauseBody, /stopPolling\(\);/);
});

test("ralph instructions keep the loop running after a passing non-final story", async () => {
  const skill = await readFile("skills/ralph-loop/SKILL.md", "utf8");
  const planScript = await readFile("skills/ralph-loop-plan/scripts/init-ralph-loop.mjs", "utf8");

  for (const text of [skill, planScript]) {
    assert.doesNotMatch(text, /Set `status` to `paused` when this story is verified/);
    assert.match(text, /leave (?:\\`|`)state\.json(?:\\`|`) status as (?:\\`|`)running/);
    assert.match(text, /MUST set (?:\\`|`)state\.json(?:\\`|`) status to (?:\\`|`)blocked/);
  }
});
