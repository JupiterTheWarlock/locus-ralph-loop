---
name: ralph-loop-plan
description: "Create and fill Ralph Loop planning files under Locus/ralph-loop/loops, including manifest.json, prd.md, prd.json, progress.md, prompt.md, and state.json before the controller runs."
allowed-tools:
  - bash
  - read
  - edit
  - grep
  - ask_user_question
---

# Ralph Loop Plan

Use this skill when asked to create, prepare, or update a Ralph Loop plan before running the Locus Ralph Loop controller. The job is to create a durable loop folder with PRD and state files, then fill those files so later Ralph Loop iterations can execute without relying on chat history.

Do not implement the requested feature. Only plan and prepare the loop files.

## Files

Each loop lives under:

```text
Locus/ralph-loop/loops/<loop-id>/
```

The initializer creates:

- `manifest.json`: loop identity, title, objective, branch name, file map, planning status.
- `../index.json`: loop catalog used by the View when folder listing is unavailable.
- `prd.md`: human-readable PRD.
- `prd.json`: machine-readable Ralph task list.
- `progress.md`: durable cross-iteration memory.
- `prompt.md`: one-iteration agent contract.
- `state.json`: View/controller runtime state.
- `runs/`: per-run artifacts.
- `archive/`: archived loop files if this folder is reused later.

## Workflow

1. Inspect the repository enough to understand the project name, stack, likely verification commands, and relevant ownership boundaries.
2. Choose a short kebab-case loop id from the feature objective. Use `ralph/<loop-id>` as `branchName` unless the user provides a branch.
3. Run the initializer from this skill folder:

```bash
node skills/ralph-loop-plan/scripts/init-ralph-loop.mjs \
  --workspace . \
  --slug <loop-id> \
  --title "<Feature Title>" \
  --objective "<one sentence objective>" \
  --project "<Project Name>"
```

Use `--force` only when the user explicitly wants to overwrite an existing loop folder.

4. Read the generated `prd.md`, `prd.json`, `progress.md`, and `manifest.json`.
5. Ask at most three focused clarifying questions only if the feature cannot be decomposed safely from the request and repository context.
6. Fill `prd.md` with:
   - Introduction
   - Goals
   - User Stories
   - Functional Requirements
   - Non-Goals
   - Technical Considerations
   - Success Metrics
   - Open Questions
7. Fill `prd.json` with the same story set in Ralph format:

```json
{
  "project": "ProjectName",
  "branchName": "ralph/feature-name",
  "description": "Feature summary",
  "userStories": [
    {
      "id": "US-001",
      "title": "One focused checkpoint",
      "description": "As a ...",
      "acceptanceCriteria": ["Specific verifiable criterion", "Typecheck passes"],
      "priority": 1,
      "passes": false,
      "notes": ""
    }
  ]
}
```

8. Update `progress.md` with a concise `## Planning Notes` section containing verification commands, known repo patterns, and next-run warnings that every iteration should read.
9. Ensure `prompt.md` tells each Ralph iteration to update `state.json` before it ends:
   - `status: "done"` only when every story has `passes: true`.
   - `status: "blocked"` when verification or tooling prevents marking the story passed.
   - If verification is unavailable or fails and the story remains `passes: false`, the iteration MUST set `state.json` status to `blocked`.
   - Leave `status: "running"` after a verified non-final story so the controller auto-continues.
10. Update `manifest.json` and `Locus/ralph-loop/index.json` to set `status` to `ready` once `prd.md` and `prd.json` are filled.
11. Validate:
    - `prd.json` parses as JSON.
    - Every story is small enough for one Ralph Loop iteration.
    - Stories are ordered by dependency.
    - Every story starts with `passes: false`.
    - Every story has concrete acceptance criteria.
    - Every story includes the cheapest relevant verification, usually `Typecheck passes` or a repo-specific test command.
    - UI stories include a browser or visual verification criterion when browser tools are available.

## Verification Safety

- Add repository-local verification commands only; do not tell Ralph to discover tools with broad scans like `find /` or recursive searches outside the workspace.
- For Unity projects, prefer the known Unity/MCP compile command for that repo. Do not use raw `dotnet build` over Unity source files as a substitute unless the repo already documents a generated project with Unity references.
- If required verification is unavailable, instruct Ralph to record the blocker, leave the story `passes: false`, and MUST set `state.json` status to `blocked` instead of marking it complete.

## Story Rules

- Prefer dependency order: schema/storage, backend/API, UI, integration, cleanup.
- Split stories that combine unrelated files, broad refactors, or multiple user-visible workflows.
- Keep each story completable in one fresh session.
- Do not use vague criteria such as "works correctly" or "good UX".
- Put out-of-scope work into Non-Goals instead of adding optional stories.

## Output

End with:

- Loop folder path.
- Branch name.
- Number of planned stories.
- Verification performed on the plan files.
- Next action for the user: open the Ralph Loop View, select this loop, and start or continue it.
