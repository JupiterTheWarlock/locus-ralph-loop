---
name: ralph-loop
description: "Iteration contract for the Ralph Loop controller: read a selected loop folder, enforce its local branchName, advance one prd.json story at a time, and use the promise completion marker only when the full story set is complete."
allowed-tools:
  - bash
  - read
  - edit
  - grep
  - ask_user_question
---

# Ralph Loop

Use this skill when the Locus Ralph Loop controller sends a `/ralph-loop` request. It follows the Ralph CLI loop shape: each iteration reads the selected loop folder, durable progress, and current repository state, then completes exactly one highest-priority pending story before handing context back to the next iteration.

## Loop Contract

Each invocation is one iteration. Do not treat Ralph Loop as a separate agent configuration surface; it is a prompt contract delivered through the normal Locus session input path.

1. Read the loop folder path from the controller prompt.
2. Read `prompt.md`, `prd.json`, `progress.md`, and `state.json` in that loop folder. Treat those files as the source of truth.
3. Check the required local branch from `prd.json` field `branchName`. If the current branch differs, switch to it; if it does not exist, create it locally before editing code. Do not continue on the original branch.
4. Choose the highest-priority story in `prd.json` where `passes: false`.
5. Complete only that story. Do not expand scope opportunistically.
6. Run the cheapest relevant verification for the work performed in this iteration.
7. Write reusable findings, pitfalls, and next-iteration context to the loop folder `progress.md`.
8. If verification passes, mark the completed story `passes: true` in `prd.json` and add concise `notes`.
9. If this iteration changes code, follow the project's commit convention. If there is not enough context or the user does not want commits, clearly list the uncommitted changes.
10. Before ending, update the loop folder `state.json` so the controller can stop polling:
    - Set `status` to `done` only when every story in `prd.json` has `passes: true`.
    - Set `status` to `blocked` when verification or tooling prevents marking the story `passes: true`; keep `currentStory` on the blocked story and summarize the blocker in `progress` or `lastError`.
    - If verification is unavailable or fails and the story remains `passes: false`, you MUST set `state.json` status to `blocked` before your final response.
    - If this story is verified and `passes: true` but more stories remain, leave `state.json` status as `running` and keep `currentStory` on the story you just completed. Do not set `paused`; the controller will detect `prd.json` and launch the next iteration.
11. If the full story set is complete and verified, output exactly `<promise>COMPLETE</promise>`. Otherwise, end the response normally after completing one story.

## Verification Safety

- Run only repository-local or explicitly documented verification commands.
- Do not run broad filesystem discovery such as `find /`, recursive searches outside the repository, or long environment scans to locate tools.
- In Unity projects, use the project's documented Unity/MCP compile path. Do not substitute raw `dotnet build` over Unity source files unless the repo already has a known working generated project with Unity references.
- If the required verification tool is unavailable, record the blocker in `progress.md`, leave the story `passes: false`, MUST set `state.json` status to `blocked`, and end normally.

## Output Format

Keep the final response brief:

- Loop folder and story completed in this iteration.
- Verification result.
- Next checkpoint, if continuing.
- `<promise>COMPLETE</promise>` only when the full `prd.json` story set is complete.

Do not claim completion without concrete verification.
