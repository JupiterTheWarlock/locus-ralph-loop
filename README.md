# Locus Ralph Loop

Locus Ralph Loop is a Locus plugin that adds a Ralph-style controller View and planning skill for long-running agent work.

The plugin does not patch Locus core or launch a separate coding CLI. It runs inside a Locus View and drives Locus sessions through the public View runtime session API.

## Components

- `views/ralph-loop`: controller panel for selecting, starting, continuing, pausing, and tracking loop iterations.
- `skills/ralph-loop-plan`: planning skill that creates and fills loop folders under `Locus/ralph-loop/loops/<loop-id>/`.
- `skills/ralph-loop`: iteration contract for Locus agents.
- `rules/ralph-loop-guardrails.md`: lightweight guardrails for focused checkpoint work.

## Install From Source

Use Locus plugin install from this repository root or GitHub repository:

```text
locus.plugin.json
views/ralph-loop/
skills/ralph-loop/
rules/ralph-loop-guardrails.md
```

## How It Works

The View stores loop state in the active workspace:

- `Locus/ralph-loop/index.json`
- `Locus/ralph-loop/loops/<loop-id>/manifest.json`
- `Locus/ralph-loop/loops/<loop-id>/prd.md`
- `Locus/ralph-loop/loops/<loop-id>/prd.json`
- `Locus/ralph-loop/loops/<loop-id>/progress.md`
- `Locus/ralph-loop/loops/<loop-id>/prompt.md`
- `Locus/ralph-loop/loops/<loop-id>/state.json`

Create a loop with `/ralph-loop-plan`, then open the `Ralph Loop` View and select the generated loop folder. Each iteration creates a fresh Locus session, sends one focused prompt, waits for the run to finish, records the result in that loop folder, and continues until the agent emits:

- `<promise>COMPLETE</promise>`

If `<promise>COMPLETE</promise>` is not present, the controller starts another iteration until the maximum iteration count is reached. The controller prompt requires the agent to switch to or create the local `branchName` from `prd.json` before editing project files.

## Status

See `docs/production-runtime-notes.md` for production test notes and current Locus View runtime API gaps.
