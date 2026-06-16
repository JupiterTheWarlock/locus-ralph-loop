import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const scriptPath = fileURLToPath(new URL("./init-ralph-loop.mjs", import.meta.url));

test("creates a Ralph loop folder with planning templates", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "locus-ralph-loop-"));
  try {
    const result = spawnSync(
      process.execPath,
      [
        scriptPath,
        "--workspace",
        workspace,
        "--slug",
        "task-priority",
        "--title",
        "Task Priority",
        "--objective",
        "Add priority levels to tasks.",
        "--project",
        "TaskApp",
      ],
      { encoding: "utf8" },
    );

    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    const loopDir = path.join(workspace, "Locus", "ralph-loop", "loops", "task-priority");
    assert.equal(output.loopId, "task-priority");
    assert.equal(output.loopDir, loopDir);

    const index = JSON.parse(await readFile(path.join(workspace, "Locus", "ralph-loop", "index.json"), "utf8"));
    assert.equal(index.schemaVersion, 1);
    assert.deepEqual(index.loops, [
      {
        id: "task-priority",
        title: "Task Priority",
        branchName: "ralph/task-priority",
        status: "planned",
        path: "Locus/ralph-loop/loops/task-priority",
      },
    ]);

    const manifest = JSON.parse(await readFile(path.join(loopDir, "manifest.json"), "utf8"));
    assert.equal(manifest.id, "task-priority");
    assert.equal(manifest.title, "Task Priority");
    assert.equal(manifest.branchName, "ralph/task-priority");
    assert.equal(manifest.status, "planned");

    const prd = await readFile(path.join(loopDir, "prd.md"), "utf8");
    assert.match(prd, /# PRD: Task Priority/);
    assert.match(prd, /Add priority levels to tasks\./);
    assert.match(prd, /US-001/);

    const prdJson = JSON.parse(await readFile(path.join(loopDir, "prd.json"), "utf8"));
    assert.equal(prdJson.project, "TaskApp");
    assert.equal(prdJson.branchName, "ralph/task-priority");
    assert.equal(prdJson.userStories[0].passes, false);
    assert.deepEqual(prdJson.userStories[0].acceptanceCriteria, ["Typecheck passes"]);

    const progress = await readFile(path.join(loopDir, "progress.md"), "utf8");
    assert.match(progress, /# Ralph Progress Log/);
    assert.match(progress, /## Codebase Patterns/);

    const prompt = await readFile(path.join(loopDir, "prompt.md"), "utf8");
    assert.match(prompt, /Read the PRD at `prd\.json`/);
    assert.match(prompt, /Check you're on the correct branch from PRD `branchName`/);
    assert.match(prompt, /update `state\.json` so the Ralph Loop controller can stop polling/);

    const state = JSON.parse(await readFile(path.join(loopDir, "state.json"), "utf8"));
    assert.equal(state.loopId, "task-priority");
    assert.equal(state.status, "idle");
    assert.equal(state.iteration, 0);
    assert.deepEqual(state.sessionIds, []);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
