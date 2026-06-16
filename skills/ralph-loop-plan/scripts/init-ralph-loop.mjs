#!/usr/bin/env node
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

function parseArgs(argv) {
  const args = {
    workspace: process.cwd(),
    slug: "",
    title: "",
    objective: "",
    project: "",
    branchPrefix: "ralph",
    maxIterations: 20,
    locale: "zh",
    force: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--force") {
      args.force = true;
      continue;
    }
    if (!arg.startsWith("--")) {
      throw new Error(`Unexpected argument: ${arg}`);
    }
    const key = arg.slice(2);
    const value = argv[i + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for ${arg}`);
    }
    i += 1;
    if (!(key in args)) {
      throw new Error(`Unknown option: ${arg}`);
    }
    args[key] = value;
  }

  args.slug = slugify(args.slug || args.title || args.objective);
  args.title = args.title.trim() || titleFromSlug(args.slug);
  args.objective = args.objective.trim() || "Fill in the Ralph Loop objective.";
  args.project = args.project.trim() || "CurrentProject";
  args.branchPrefix = slugify(args.branchPrefix || "ralph");
  args.maxIterations = clampInteger(args.maxIterations, 1, 200, 20);
  args.locale = args.locale === "en" ? "en" : "zh";
  return args;
}

function slugify(value) {
  const slug = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
  return slug || "new-ralph-loop";
}

function titleFromSlug(slug) {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function clampInteger(value, min, max, fallback) {
  const number = Number.parseInt(String(value), 10);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}

async function exists(target) {
  try {
    await stat(target);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

async function readJson(target, fallback) {
  try {
    return JSON.parse(await readFile(target, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return fallback;
    throw error;
  }
}

function nowIso() {
  return new Date().toISOString();
}

function json(data) {
  return `${JSON.stringify(data, null, 2)}\n`;
}

function prdMarkdown({ title, objective }) {
  return `# PRD: ${title}

## Introduction

${objective}

## Goals

- Fill in specific, measurable goals before running Ralph Loop.

## User Stories

### US-001: Initial checkpoint
**Description:** As a project maintainer, I want a first focused checkpoint so that Ralph Loop can start from a concrete task.

**Acceptance Criteria:**
- [ ] Replace this placeholder with a verifiable criterion.
- [ ] Typecheck passes.

## Functional Requirements

- FR-1: Replace this placeholder with an explicit requirement.

## Non-Goals

- Record out-of-scope work here to keep Ralph Loop narrow.

## Technical Considerations

- Add repository-specific constraints, commands, and ownership notes here.

## Success Metrics

- Define the concrete signal that the full loop is complete.

## Open Questions

- Resolve or remove open questions before starting unattended iterations.
`;
}

function progressMarkdown({ title }) {
  return `# Ralph Progress Log

Loop: ${title}
Started: ${nowIso()}

## Codebase Patterns

- Add reusable patterns discovered during planning or execution here.

---
`;
}

function promptMarkdown() {
  return `# Ralph Loop Agent Instructions

You are running one autonomous Ralph Loop iteration for a software project.

## Task

1. Read the PRD at \`prd.json\` in this loop folder.
2. Read \`progress.md\`; check \`## Codebase Patterns\` first.
3. Check you're on the correct branch from PRD \`branchName\`. If not, switch to it or create it locally from the current base branch before editing code.
4. Do not continue on the original branch. If the branch cannot be created or checked out, stop and report the blocker.
5. Pick the highest-priority user story where \`passes: false\`.
6. Implement exactly that single user story.
7. Run the cheapest relevant verification for the files changed.
8. If verification passes, commit the code changes with message \`feat: [Story ID] - [Story Title]\`, unless the repository explicitly forbids commits.
9. Update \`prd.json\` to set the completed story's \`passes\` to \`true\` and add concise \`notes\`.
10. Append progress to \`progress.md\`.
11. Before ending, update \`state.json\` so the Ralph Loop controller can stop polling:
    - Set \`status\` to \`done\` only when every story in \`prd.json\` has \`passes: true\`.
    - Set \`status\` to \`blocked\` when verification or tooling prevents marking the story \`passes: true\`; keep \`currentStory\` on the blocked story and summarize the blocker in \`progress\` or \`lastError\`.
    - If verification is unavailable or fails and the story remains \`passes: false\`, you MUST set \`state.json\` status to \`blocked\` before your final response.
    - If this story is verified and \`passes: true\` but more stories remain, leave \`state.json\` status as \`running\` and keep \`currentStory\` on the story you just completed. Do not set \`paused\`; the controller will detect \`prd.json\` and launch the next iteration.

## Verification Safety

- Run only repository-local or explicitly documented verification commands.
- Do not run broad filesystem discovery such as \`find /\`, \`Get-ChildItem -Recurse\` outside the repository, or long environment scans to locate tools.
- For Unity projects, prefer the project's documented Unity/MCP compile command. Do not substitute raw \`dotnet build\` over Unity source files unless the project already has a known working generated project with Unity references.
- If the required verification tool is unavailable, record the blocker in \`progress.md\`, leave the story's \`passes\` as \`false\`, MUST set \`state.json\` status to \`blocked\`, and end normally so the next iteration can retry or the user can reconnect the tool.
- Do not mark a story \`passes: true\` unless its acceptance criteria verification actually ran or the PRD explicitly allows the documented fallback.

## Progress Entry Format

Append this format to \`progress.md\`:

\`\`\`markdown
## [Date/Time] - [Story ID]
- What was implemented
- Files changed
- Verification run and result
- Learnings for future iterations:
  - Reusable patterns
  - Gotchas
  - Useful context
---
\`\`\`

## Stop Condition

After one story is completed, check if all stories in \`prd.json\` have \`passes: true\`.

If all stories are complete and verified, reply exactly:
\`<promise>COMPLETE</promise>\`

If any story remains incomplete, end normally after the progress summary.
`;
}

async function createLoop(args) {
  const rootDir = path.join(args.workspace, "Locus", "ralph-loop");
  const loopsDir = path.join(rootDir, "loops");
  const loopDir = path.join(loopsDir, args.slug);
  const relativeLoopDir = path.join("Locus", "ralph-loop", "loops", args.slug).replace(/\\/g, "/");
  const branchName = `${args.branchPrefix}/${args.slug}`;
  const createdAt = nowIso();

  if ((await exists(loopDir)) && !args.force) {
    throw new Error(`Loop folder already exists: ${loopDir}. Use --force to overwrite template files.`);
  }

  await mkdir(path.join(loopDir, "runs"), { recursive: true });
  await mkdir(path.join(loopDir, "archive"), { recursive: true });

  const manifest = {
    schemaVersion: 1,
    id: args.slug,
    title: args.title,
    objective: args.objective,
    project: args.project,
    branchName,
    status: "planned",
    createdAt,
    updatedAt: createdAt,
    files: {
      manifest: "manifest.json",
      prd: "prd.md",
      prdJson: "prd.json",
      progress: "progress.md",
      prompt: "prompt.md",
      state: "state.json",
      runs: "runs",
      archive: "archive",
    },
  };

  const prdJson = {
    project: args.project,
    branchName,
    description: args.objective,
    userStories: [
      {
        id: "US-001",
        title: "Initial checkpoint",
        description:
          "As a project maintainer, I want a first focused checkpoint so that Ralph Loop can start from a concrete task.",
        acceptanceCriteria: ["Typecheck passes"],
        priority: 1,
        passes: false,
        notes: "",
      },
    ],
  };

  const state = {
    schemaVersion: 1,
    loopId: args.slug,
    loopDir: relativeLoopDir,
    status: "idle",
    locale: args.locale,
    model: "",
    maxIterations: args.maxIterations,
    iteration: 0,
    sessionId: null,
    rootSessionId: null,
    batchStartedAt: null,
    sessionIds: [],
    autoArchiveOnComplete: false,
    archivedSessionIds: [],
    progress: "",
    lastError: "",
    runs: [],
  };

  await writeFile(path.join(loopDir, "manifest.json"), json(manifest), "utf8");
  await writeFile(path.join(loopDir, "prd.md"), prdMarkdown(args), "utf8");
  await writeFile(path.join(loopDir, "prd.json"), json(prdJson), "utf8");
  await writeFile(path.join(loopDir, "progress.md"), progressMarkdown(args), "utf8");
  await writeFile(path.join(loopDir, "prompt.md"), promptMarkdown(), "utf8");
  await writeFile(path.join(loopDir, "state.json"), json(state), "utf8");

  const indexPath = path.join(rootDir, "index.json");
  const index = await readJson(indexPath, { schemaVersion: 1, loops: [] });
  const loops = Array.isArray(index.loops) ? index.loops : [];
  const indexEntry = {
    id: args.slug,
    title: args.title,
    branchName,
    status: "planned",
    path: relativeLoopDir,
  };
  const nextLoops = [
    indexEntry,
    ...loops.filter((loop) => loop?.id !== args.slug),
  ].sort((left, right) => String(left.id).localeCompare(String(right.id)));
  await writeFile(indexPath, json({ schemaVersion: 1, loops: nextLoops }), "utf8");

  return {
    loopId: args.slug,
    loopDir,
    branchName,
    files: manifest.files,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const result = await createLoop(args);
  process.stdout.write(json(result));
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
