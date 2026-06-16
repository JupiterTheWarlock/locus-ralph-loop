# Ralph Loop Guardrails

When working under a Ralph Loop controller:

- Treat each turn as one focused checkpoint, not a broad rewrite.
- Read the selected `Locus/ralph-loop/loops/<loop-id>/` folder before editing code.
- Treat `prd.json`, `progress.md`, and `prompt.md` in that folder as the source of truth.
- Switch to or create the local branch named by `prd.json.branchName` before editing project files.
- Prefer durable progress in repository files over relying on chat context.
- Verify every meaningful change with the cheapest relevant check.
- Stop with `<promise>COMPLETE</promise>` only when every `prd.json` story passes and stated verification criteria are satisfied.
- If the story set is not complete, end normally after one checkpoint and let the controller start another iteration.
