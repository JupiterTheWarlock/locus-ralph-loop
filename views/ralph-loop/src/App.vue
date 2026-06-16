<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { view } from "@locus/view-runtime";

type LoopStatus = "idle" | "running" | "paused" | "done" | "blocked" | "error";
type Locale = "zh" | "en";

interface ModelOption {
  id: string;
  name: string;
  provider: string;
}

interface LoopRun {
  iteration: number;
  sessionId: string;
  runId: string;
  status: string;
  summary: string;
  finishedAt: string;
}

interface CurrentStory {
  id: string;
  title: string;
  priority: number;
}

interface LoopState {
  schemaVersion: number;
  loopId: string;
  loopDir: string;
  sessionId: string | null;
  rootSessionId: string | null;
  batchStartedAt: string | null;
  sessionIds: string[];
  autoArchiveOnComplete: boolean;
  archivedSessionIds: string[];
  model: string;
  locale: Locale;
  maxIterations: number;
  iteration: number;
  status: LoopStatus;
  currentStory: CurrentStory | null;
  progress: string;
  lastError: string;
  runs: LoopRun[];
}

interface LoopManifest {
  schemaVersion: number;
  id: string;
  title: string;
  objective: string;
  project: string;
  branchName: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  files?: Record<string, string>;
}

interface LoopIndex {
  schemaVersion: number;
  loops: Array<{
    id: string;
    title: string;
    branchName: string;
    status: string;
    path: string;
  }>;
}

interface RalphPrd {
  project?: string;
  branchName?: string;
  description?: string;
  userStories?: Array<{
    id?: string;
    title?: string;
    priority?: number;
    passes?: boolean;
  }>;
}

interface LoopEntry {
  id: string;
  title: string;
  branchName: string;
  status: string;
  path: string;
  updatedAt: string;
  iteration: number;
  maxIterations: number;
  doneStories: number;
  totalStories: number;
}

const rootPath = "Locus/ralph-loop";
const loopsPath = `${rootPath}/loops`;
const indexPath = `${rootPath}/index.json`;
const locusConfigDir = "C:/Users/Administrator/AppData/Roaming/locus";

const runtimeView = view as typeof view & {
  models?: {
    list?: () => Promise<ModelOption[]>;
    current?: () => Promise<ModelOption | null>;
  };
  session: typeof view.session & {
    archive?: (sessionId: string) => Promise<void>;
  };
};
const runtimeFs = view.fs as typeof view.fs & {
  readdir?: (path: string) => Promise<unknown[]>;
};
const legacyModelsApi = (globalThis as typeof globalThis & {
  locus?: {
    models?: {
      list?: () => Promise<ModelOption[]>;
      current?: () => Promise<ModelOption | null>;
    };
  };
}).locus?.models;

const loops = ref<LoopEntry[]>([]);
const selectedLoopId = ref("");
const selectedManifest = ref<LoopManifest | null>(null);
const progressLog = ref("");
const loopLoadError = ref("");
const modelLoadError = ref("");
const runtimeModels = ref<ModelOption[]>([]);
const runtimeCurrentModel = ref<ModelOption | null>(null);
const stopRequested = ref(false);
const pollingTimer = ref<number | null>(null);
const pollingBusy = ref(false);

const state = ref<LoopState>(emptyState());

const text = {
  zh: {
    ready: "就绪",
    noLoop: "没有 Ralph Loop",
    refresh: "刷新",
    openSession: "打开会话",
    start: "开始/继续",
    pause: "暂停",
    reset: "重置运行",
    archiveBatch: "归档本批次",
    autoArchive: "完成后自动归档",
    loop: "Ralph Loop",
    branch: "分支",
    model: "模型",
    defaultModel: "跟随 Locus 默认模型",
    maxIterations: "最大迭代",
    session: "最近会话",
    newSession: "下一轮将新建会话",
    currentStory: "当前 Story",
    noCurrentStory: "没有正在运行的 story",
    progress: "进展",
    noProgress: "还没有迭代记录。",
    runs: "运行记录",
    runCount: (count: number) => `${count} 条`,
    noRuns: "暂无运行记录。",
    noSummary: "没有摘要。",
    maxIterationsReached: "已达到最大迭代次数，循环暂停。",
    modelLoadFailed: "无法读取 Locus 可用模型：",
    loopLoadFailed: "无法读取 Ralph Loop：",
    language: "语言",
    archived: "已归档",
    archiveFailed: "归档失败：",
    folder: "文件夹",
    stories: "Stories",
    planned: "规划",
  },
  en: {
    ready: "Ready",
    noLoop: "No Ralph Loop",
    refresh: "Refresh",
    openSession: "Open Session",
    start: "Start/Continue",
    pause: "Pause",
    reset: "Reset Run",
    archiveBatch: "Archive batch",
    autoArchive: "Auto archive when complete",
    loop: "Ralph Loop",
    branch: "Branch",
    model: "Model",
    defaultModel: "Follow Locus default model",
    maxIterations: "Max iterations",
    session: "Latest session",
    newSession: "Next iteration will create a new session",
    currentStory: "Current Story",
    noCurrentStory: "No running story",
    progress: "Progress",
    noProgress: "No iterations yet.",
    runs: "Runs",
    runCount: (count: number) => `${count} recorded`,
    noRuns: "No runs recorded.",
    noSummary: "No summary.",
    maxIterationsReached: "Stopped at the max iteration limit.",
    modelLoadFailed: "Unable to read Locus available models: ",
    loopLoadFailed: "Unable to read Ralph Loop: ",
    language: "Language",
    archived: "Archived",
    archiveFailed: "Archive failed: ",
    folder: "Folder",
    stories: "Stories",
    planned: "Plan",
  },
};

const tr = computed(() => text[state.value.locale] ?? text.zh);
const selectedLoop = computed(() => loops.value.find((loop) => loop.id === selectedLoopId.value) ?? null);
const selectedLoopDir = computed(() => selectedLoop.value?.path ?? (selectedLoopId.value ? loopDir(selectedLoopId.value) : ""));
const statePath = computed(() => selectedLoopDir.value ? `${selectedLoopDir.value}/state.json` : "");
const progressPath = computed(() => selectedLoopDir.value ? `${selectedLoopDir.value}/progress.md` : "");
const prdPath = computed(() => selectedLoopDir.value ? `${selectedLoopDir.value}/prd.json` : "");
const branchName = computed(() => selectedManifest.value?.branchName || selectedLoop.value?.branchName || "");
const storyText = computed(() => {
  const loop = selectedLoop.value;
  if (!loop) return "0/0";
  return `${loop.doneStories}/${loop.totalStories}`;
});
const modelOptions = computed(() => [
  {
    id: "",
    name: runtimeCurrentModel.value
      ? `${tr.value.defaultModel}: ${modelLabel(runtimeCurrentModel.value)}`
      : tr.value.defaultModel,
    provider: "",
  },
  ...runtimeModels.value,
]);
const busy = computed(() => state.value.status === "running");
const canRun = computed(() => !!selectedLoop.value && !busy.value && state.value.status !== "done");
const statusText = computed(() => {
  const loop = selectedLoop.value;
  if (!loop) return tr.value.noLoop;
  if (state.value.currentStory) {
    return `${loop.title} · ${state.value.status} · ${state.value.currentStory.id} · ${state.value.iteration}/${state.value.maxIterations}`;
  }
  return `${loop.title} · ${state.value.status} · ${state.value.iteration}/${state.value.maxIterations}`;
});

function emptyState(loopId = "", dir = ""): LoopState {
  return {
    schemaVersion: 1,
    loopId,
    loopDir: dir,
    sessionId: null,
    rootSessionId: null,
    batchStartedAt: null,
    sessionIds: [],
    autoArchiveOnComplete: false,
    archivedSessionIds: [],
    model: "",
    locale: "zh",
    maxIterations: 20,
    iteration: 0,
    status: "idle",
    currentStory: null,
    progress: "",
    lastError: "",
    runs: [],
  };
}

function loopDir(id: string) {
  return `${loopsPath}/${id}`;
}

function modelLabel(option: ModelOption) {
  if (!option.provider) return option.name;
  return `${option.name} · ${option.provider}`;
}

function padIteration(value: number) {
  return String(value).padStart(2, "0");
}

function batchTimestamp(date = new Date()) {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z").replace(/[:]/g, "-");
}

function sessionTitle(iteration: number) {
  const loop = selectedLoop.value;
  const batch = state.value.batchStartedAt || batchTimestamp();
  const title = loop?.title || selectedLoopId.value || "Ralph Loop";
  return `${title} ${batch} #${padIteration(iteration)}/${padIteration(state.value.maxIterations)}`;
}

function normalizeState() {
  if (state.value.locale !== "zh" && state.value.locale !== "en") {
    state.value.locale = "zh";
  }
  if (!Number.isFinite(state.value.maxIterations) || state.value.maxIterations < 1) {
    state.value.maxIterations = 1;
  }
  state.value.maxIterations = Math.min(Math.floor(state.value.maxIterations), 200);
  state.value.runs = Array.isArray(state.value.runs) ? state.value.runs : [];
  state.value.sessionIds = Array.isArray(state.value.sessionIds) ? state.value.sessionIds : [];
  state.value.archivedSessionIds = Array.isArray(state.value.archivedSessionIds)
    ? state.value.archivedSessionIds
    : [];
}

function applyLoadedState(loaded: Partial<LoopState>, dir: string) {
  state.value = {
    ...state.value,
    ...loaded,
    loopId: selectedLoopId.value,
    loopDir: dir,
  };
  normalizeState();
}

function configPath(fileName: string) {
  return `${locusConfigDir}/${fileName}`;
}

async function readText(path: string, fallback = "") {
  try {
    return String(await view.fs.readFile(path, "utf8"));
  } catch {
    return fallback;
  }
}

async function readJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readText(path, "")) as T;
  } catch {
    return fallback;
  }
}

async function readConfigText(fileName: string) {
  const raw = await view.fs.readFile(configPath(fileName), "utf8");
  return String(raw);
}

async function readConfigJson<T>(fileName: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readConfigText(fileName)) as T;
  } catch {
    return fallback;
  }
}

async function readLastModel() {
  try {
    return (await readConfigText("last_model.txt")).trim();
  } catch {
    return "";
  }
}

function formatCodexModelName(id: string, fallbackName?: string) {
  const slug = id.startsWith("openai/") ? id.slice("openai/".length) : id;
  const parts = slug.trim().toLowerCase().split("-").filter(Boolean);
  const formatted = parts.map((part) => {
    if (part === "gpt") return "GPT";
    if (part === "codex") return "Codex";
    if (part === "mini") return "Mini";
    if (part === "spark") return "Spark";
    if (part === "pro") return "Pro";
    if (/^\d/.test(part)) return part;
    return part.charAt(0).toUpperCase() + part.slice(1);
  }).join(" ");
  return formatted || fallbackName?.trim() || id;
}

function uniqueModels(models: ModelOption[]) {
  const seen = new Set<string>();
  const result: ModelOption[] = [];
  for (const model of models) {
    const id = model.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push({ ...model, id });
  }
  return result;
}

async function loadFallbackModels() {
  const defaults = await readConfigJson<{ mainModel?: string }>("model_defaults.json", {});
  const cache = await readConfigJson<{
    models?: Array<{ slug?: string; display_name?: string }>;
  }>("codex_models_cache.json", {});
  const customEndpoints = await readConfigJson<Array<{ id?: string; name?: string }>>("custom_endpoints.json", []);
  const lastModel = await readLastModel();
  const codexModels = Array.isArray(cache.models)
    ? cache.models
        .map((model) => {
          const slug = typeof model.slug === "string" ? model.slug.trim() : "";
          if (!slug) return null;
          const id = `openai/${slug}`;
          return {
            id,
            name: formatCodexModelName(id, model.display_name),
            provider: "openai_codex",
          };
        })
        .filter((model): model is ModelOption => !!model)
    : [];
  const customModels = Array.isArray(customEndpoints)
    ? customEndpoints
        .map((endpoint) => {
          const id = typeof endpoint.id === "string" ? endpoint.id.trim() : "";
          if (!id) return null;
          return {
            id: `custom/${id}`,
            name: typeof endpoint.name === "string" && endpoint.name.trim() ? endpoint.name.trim() : id,
            provider: "custom",
          };
        })
        .filter((model): model is ModelOption => !!model)
    : [];
  const list = uniqueModels([...codexModels, ...customModels]);
  const ids = new Set(list.map((model) => model.id));
  const selectedId = defaults.mainModel && ids.has(defaults.mainModel)
    ? defaults.mainModel
    : lastModel && ids.has(lastModel)
      ? lastModel
      : list[0]?.id ?? "";
  return {
    list,
    current: list.find((model) => model.id === selectedId) ?? null,
  };
}

async function ensureLoopRoot() {
  await view.fs.mkdir(loopsPath, { recursive: true });
}

async function listLoopIdsFromFolders() {
  if (!runtimeFs.readdir) return [];
  try {
    const entries = await runtimeFs.readdir(loopsPath);
    return entries
      .map((entry) => {
        if (typeof entry === "string") return entry;
        const named = entry as { name?: unknown };
        return typeof named.name === "string" ? named.name : "";
      })
      .filter((name) => /^[a-z0-9][a-z0-9-]*$/.test(name));
  } catch {
    return [];
  }
}

async function listLoopIdsFromIndex() {
  const index = await readJson<LoopIndex>(indexPath, { schemaVersion: 1, loops: [] });
  return Array.isArray(index.loops)
    ? index.loops.map((loop) => loop.id).filter((id) => typeof id === "string" && id.length > 0)
    : [];
}

async function loadLoopEntry(id: string): Promise<LoopEntry | null> {
  const dir = loopDir(id);
  const manifest = await readJson<LoopManifest | null>(`${dir}/manifest.json`, null);
  if (!manifest?.id) return null;
  const loadedState = await readJson<Partial<LoopState>>(`${dir}/state.json`, {});
  const prd = await readJson<RalphPrd>(`${dir}/prd.json`, {});
  const stories = Array.isArray(prd.userStories) ? prd.userStories : [];
  return {
    id: manifest.id,
    title: manifest.title || manifest.id,
    branchName: prd.branchName || manifest.branchName || "",
    status: loadedState.status || manifest.status || "planned",
    path: dir,
    updatedAt: manifest.updatedAt || manifest.createdAt || "",
    iteration: Number.isFinite(loadedState.iteration) ? Number(loadedState.iteration) : 0,
    maxIterations: Number.isFinite(loadedState.maxIterations) ? Number(loadedState.maxIterations) : 20,
    doneStories: stories.filter((story) => story.passes).length,
    totalStories: stories.length,
  };
}

async function readStories() {
  if (!prdPath.value) return null;
  const prd = await readJson<RalphPrd>(prdPath.value, {});
  return Array.isArray(prd.userStories) ? prd.userStories : [];
}

async function readNextStory(): Promise<CurrentStory | null> {
  const stories = await readStories();
  if (!stories) return null;
  const next = stories
    .filter((story) => !story.passes)
    .sort((left, right) => Number(left.priority ?? 999) - Number(right.priority ?? 999))[0];
  if (!next?.id) return null;
  return {
    id: next.id,
    title: next.title || "Untitled story",
    priority: Number(next.priority ?? 999),
  };
}

async function currentStoryPassed() {
  if (!state.value.currentStory) return false;
  const stories = await readStories();
  if (!stories) return false;
  return !!stories.find((story) => story.id === state.value.currentStory?.id)?.passes;
}

async function allStoriesPassed() {
  const stories = await readStories();
  return !!stories?.length && stories.every((story) => story.passes);
}

function currentRunProgressTail() {
  const marker = `## Controller Iteration ${state.value.iteration}`;
  const markerIndex = progressLog.value.lastIndexOf(marker);
  return markerIndex >= 0 ? progressLog.value.slice(markerIndex) : progressLog.value.slice(-4000);
}

function currentRunProgressLooksBlocked() {
  if (!state.value.currentStory) return false;
  const tail = currentRunProgressTail();
  if (!tail.includes(state.value.currentStory.id)) return false;
  return /passes:\s*false|passes`\s+as\s+`false|remains\s+`?passes`?\s*false|verification[^\n]*(failed|blocked|unavailable|could not|cannot|timeout|timed out|not connected)|mcp[^\n]*(unreachable|could not connect|not connected)|unity[^\n]*(not connected|unavailable|timed out|timeout)/i.test(tail);
}

function runBelongsToStory(run: LoopRun, story: CurrentStory) {
  const summary = run.summary || "";
  return summary.includes(story.id) || summary.includes(story.title);
}

function runIsInFlight(run: LoopRun) {
  return ["launching", "launched", "running"].includes(String(run.status).toLowerCase());
}

async function hasInFlightRunForStory(story: CurrentStory | null) {
  if (!story || !statePath.value) return false;
  const loaded = await readJson<Partial<LoopState>>(statePath.value, {});
  const runs = Array.isArray(loaded.runs) ? loaded.runs : state.value.runs;
  return runs.some((run) => runIsInFlight(run) && runBelongsToStory(run, story));
}

function replaceRun(runId: string, replacement: LoopRun) {
  const index = state.value.runs.findIndex((run) => run.runId === runId);
  if (index >= 0) {
    state.value.runs.splice(index, 1, replacement);
  } else {
    state.value.runs.unshift(replacement);
  }
  state.value.runs = state.value.runs.slice(0, 50);
}

async function refreshSelectedLoopFiles() {
  if (!selectedLoopId.value) return;
  const dir = loopDir(selectedLoopId.value);
  const entry = await loadLoopEntry(selectedLoopId.value);
  if (entry) {
    loops.value = [
      entry,
      ...loops.value.filter((loop) => loop.id !== entry.id),
    ].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }
  selectedManifest.value = await readJson<LoopManifest | null>(`${dir}/manifest.json`, null);
  const loaded = await readJson<Partial<LoopState>>(`${dir}/state.json`, {});
  applyLoadedState(loaded, dir);
  progressLog.value = await readText(`${dir}/progress.md`, progressLog.value);
}

async function syncRunningStateFromFiles() {
  if (state.value.status !== "running") {
    if (selectedManifest.value && selectedManifest.value.status !== state.value.status) {
      await persistLoopStatus(state.value.status);
    }
    return;
  }
  if (!(await currentStoryPassed())) {
    if (currentRunProgressLooksBlocked()) {
      state.value.status = "blocked";
      state.value.progress = state.value.currentStory
        ? `Blocked at ${state.value.currentStory.id}: verification unavailable`
        : "Blocked: verification unavailable";
      state.value.lastError = "The current iteration recorded an unavailable or failed verification result while leaving the story passes false.";
      await saveState();
      await persistLoopStatus("blocked");
      stopPolling();
    }
    return;
  }

  if (await allStoriesPassed()) {
    state.value.currentStory = null;
    state.value.status = "done";
    await saveState();
    await persistLoopStatus(state.value.status);
    stopPolling();
    if (state.value.autoArchiveOnComplete) {
      try {
        await archiveBatchSessions();
      } catch (error) {
        state.value.lastError = `${tr.value.archiveFailed}${error instanceof Error ? error.message : String(error)}`;
        await saveState();
      }
    }
    return;
  }

  if (state.value.iteration >= state.value.maxIterations) {
    state.value.currentStory = await readNextStory();
    state.value.status = "paused";
    state.value.lastError = tr.value.maxIterationsReached;
    await saveState();
    await persistLoopStatus("paused");
    return;
  }

  await runOneIteration();
}

async function pollSelectedLoop() {
  if (pollingBusy.value) return;
  pollingBusy.value = true;
  try {
    await refreshSelectedLoopFiles();
    await syncRunningStateFromFiles();
  } finally {
    pollingBusy.value = false;
  }
}

function startPolling() {
  if (pollingTimer.value !== null) return;
  pollingTimer.value = window.setInterval(() => {
    void pollSelectedLoop();
  }, 5000);
}

function stopPolling() {
  if (pollingTimer.value === null) return;
  window.clearInterval(pollingTimer.value);
  pollingTimer.value = null;
}

async function loadLoops() {
  loopLoadError.value = "";
  try {
    await ensureLoopRoot();
    const ids = Array.from(new Set([...(await listLoopIdsFromFolders()), ...(await listLoopIdsFromIndex())]));
    const entries = (await Promise.all(ids.map((id) => loadLoopEntry(id)))).filter(
      (entry): entry is LoopEntry => !!entry,
    );
    loops.value = entries.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    if (!selectedLoopId.value || !loops.value.some((loop) => loop.id === selectedLoopId.value)) {
      selectedLoopId.value = loops.value[0]?.id ?? "";
    }
    await loadSelectedLoop();
  } catch (error) {
    loopLoadError.value = error instanceof Error ? error.message : String(error);
  }
}

async function loadSelectedLoop() {
  if (!selectedLoopId.value) {
    selectedManifest.value = null;
    progressLog.value = "";
    state.value = emptyState();
    return;
  }
  const dir = loopDir(selectedLoopId.value);
  selectedManifest.value = await readJson<LoopManifest | null>(`${dir}/manifest.json`, null);
  const loaded = await readJson<Partial<LoopState>>(`${dir}/state.json`, {});
  state.value = emptyState(selectedLoopId.value, dir);
  applyLoadedState(loaded, dir);
  progressLog.value = await readText(`${dir}/progress.md`, "");
}

async function selectLoop() {
  await loadSelectedLoop();
}

async function saveState() {
  if (!selectedLoopDir.value) return;
  await view.fs.writeFile(statePath.value, JSON.stringify(state.value, null, 2), "utf8");
}

async function appendProgress(text: string) {
  if (!selectedLoopDir.value) return;
  await view.fs.appendFile(progressPath.value, `${text.trim()}\n\n`, "utf8");
  progressLog.value = await readText(progressPath.value, "");
}

async function persistLoopStatus(status: string) {
  const manifest = selectedManifest.value;
  if (!manifest || !selectedLoopDir.value) return;
  const nextManifest = {
    ...manifest,
    status,
    updatedAt: new Date().toISOString(),
  };
  selectedManifest.value = nextManifest;
  await view.fs.writeFile(`${selectedLoopDir.value}/manifest.json`, JSON.stringify(nextManifest, null, 2), "utf8");

  const index = await readJson<LoopIndex>(indexPath, { schemaVersion: 1, loops: [] });
  const currentEntry = {
    id: nextManifest.id,
    title: nextManifest.title,
    branchName: branchName.value,
    status,
    path: selectedLoopDir.value,
  };
  const rest = Array.isArray(index.loops) ? index.loops.filter((loop) => loop.id !== nextManifest.id) : [];
  await view.fs.writeFile(
    indexPath,
    JSON.stringify({ schemaVersion: 1, loops: [currentEntry, ...rest] }, null, 2),
    "utf8",
  );
}

async function archiveBatchSessions() {
  const archive = runtimeView.session.archive;
  if (!archive) {
    throw new Error("The installed Locus View runtime does not expose session archive API yet.");
  }
  const targets = state.value.sessionIds.filter(
    (sessionId) => sessionId && !state.value.archivedSessionIds.includes(sessionId),
  );
  for (const sessionId of targets) {
    await archive(sessionId);
    state.value.archivedSessionIds.push(sessionId);
  }
  await saveState();
}

async function archiveBatchFromUi() {
  try {
    state.value.lastError = "";
    await archiveBatchSessions();
  } catch (error) {
    state.value.lastError = `${tr.value.archiveFailed}${error instanceof Error ? error.message : String(error)}`;
    await saveState();
  }
}

async function loadModels() {
  modelLoadError.value = "";
  try {
    const listModels = runtimeView.models?.list ?? legacyModelsApi?.list;
    const currentModel = runtimeView.models?.current ?? legacyModelsApi?.current;
    if (listModels) {
      const list = await listModels();
      runtimeCurrentModel.value = currentModel ? await currentModel() : null;
      runtimeModels.value = Array.isArray(list) ? list : [];
    } else {
      const fallback = await loadFallbackModels();
      runtimeModels.value = fallback.list;
      runtimeCurrentModel.value = fallback.current;
    }
    if (state.value.model && !runtimeModels.value.some((model) => model.id === state.value.model)) {
      state.value.model = "";
      await saveState();
    }
  } catch (error) {
    runtimeModels.value = [];
    runtimeCurrentModel.value = null;
    modelLoadError.value = error instanceof Error ? error.message : String(error);
  }
}

async function resolveModelForRun() {
  const explicit = state.value.model.trim();
  if (explicit) return explicit;
  const currentModel = runtimeView.models?.current ?? legacyModelsApi?.current;
  if (currentModel) {
    const model = await currentModel();
    runtimeCurrentModel.value = model;
    if (model?.id) return model.id;
  }
  const fallback = await loadFallbackModels();
  runtimeModels.value = fallback.list;
  runtimeCurrentModel.value = fallback.current;
  return fallback.current?.id ?? null;
}

async function createIterationSession(iteration: number) {
  if (!state.value.batchStartedAt) {
    state.value.batchStartedAt = batchTimestamp();
  }
  const parentSessionId = iteration > 1 ? state.value.rootSessionId : null;
  const sessionId = await view.session.create({
    title: sessionTitle(iteration),
    parentSessionId,
    sessionType: "chat",
  });
  if (!state.value.rootSessionId) {
    state.value.rootSessionId = sessionId;
  }
  state.value.sessionId = sessionId;
  if (!state.value.sessionIds.includes(sessionId)) {
    state.value.sessionIds.push(sessionId);
  }
  await saveState();
  return sessionId;
}

function iterationPrompt(iteration: number) {
  return [
    "/ralph-loop",
    "",
    "You are running one iteration under the Locus Ralph Loop controller.",
    "",
    `Loop folder: ${selectedLoopDir.value}`,
    `PRD JSON: ${prdPath.value}`,
    `Progress log: ${progressPath.value}`,
    `Required branch: ${branchName.value}`,
    state.value.currentStory
      ? `Current story: ${state.value.currentStory.id} - ${state.value.currentStory.title}`
      : "Current story: read prd.json and choose the highest-priority story with passes false",
    "",
    "Mandatory first action: inspect git state and switch to the required branch. If the branch does not exist, create it locally before editing project files.",
    "Do not continue on the original branch. If branch creation or switching fails, stop and report the blocker.",
    "",
    "Verification safety: run only repository-local or explicitly documented verification commands.",
    "Do not run broad filesystem discovery such as find /, recursive searches outside the repository, or long scans to locate Unity/tools.",
    "For Unity projects, use the project's documented Unity/MCP compile command. Do not substitute raw dotnet build over Unity source files unless the repo documents a generated project with Unity references.",
    "If required verification is unavailable, record the blocker, leave the story passes false, and end normally.",
    "",
    "Read prompt.md, prd.json, progress.md, and state.json from the loop folder. The files are the source of truth; do not rely on prior chat context.",
    "Advance exactly one highest-priority user story where passes is false.",
    "Before finishing, persist reusable findings or next-step context to progress.md when useful.",
    "Before finishing, update state.json so the controller can stop polling:",
    "- status done only when every story in prd.json has passes true.",
    "- status blocked when verification or tooling prevents marking the story passes true; keep currentStory on the blocked story and summarize the blocker in progress/lastError.",
    "- if verification is unavailable or fails and the story remains passes false, you MUST set state.json status to blocked before your final response.",
    "- if this story is verified and passes true but more stories remain, leave state.json status as running and keep currentStory on the story you just completed. Do not set paused; the controller will detect prd.json and launch the next iteration.",
    "Stop condition aligned with Ralph: if the full story set is complete and verified, output exactly <promise>COMPLETE</promise>.",
    "Otherwise, end your response normally after completing one story. The controller will start the next fresh session.",
    "",
    "Also include a brief progress summary, verification result, and the next story if continuing.",
    `Iteration: ${iteration}/${state.value.maxIterations}`,
  ].join("\n");
}

async function runOneIteration() {
  const iteration = state.value.iteration + 1;
  state.value.currentStory = await readNextStory();
  if (await hasInFlightRunForStory(state.value.currentStory)) {
    state.value.status = "running";
    state.value.progress = state.value.currentStory
      ? `Waiting for in-flight ${state.value.currentStory.id}: ${state.value.currentStory.title}`
      : "Waiting for in-flight run";
    await saveState();
    await persistLoopStatus("running");
    startPolling();
    return;
  }
  state.value.iteration = iteration;
  state.value.status = "running";
  state.value.progress = state.value.currentStory
    ? `Running ${state.value.currentStory.id}: ${state.value.currentStory.title}`
    : `Running iteration ${iteration}`;
  const reservationRunId = `launching-${iteration}-${Date.now()}`;
  state.value.runs.unshift({
    iteration,
    sessionId: "",
    runId: reservationRunId,
    status: "launching",
    summary: state.value.progress,
    finishedAt: new Date().toISOString(),
  });
  state.value.runs = state.value.runs.slice(0, 50);
  await saveState();
  await persistLoopStatus("running");
  await refreshSelectedLoopFiles();

  const sessionId = await createIterationSession(iteration);
  const response = await view.session.chat({
    text: iterationPrompt(iteration),
    sessionId,
    sessionTitle: sessionTitle(iteration),
    sessionType: "chat",
    model: await resolveModelForRun(),
    mode: "build",
    show: false,
  });

  state.value.sessionId = response.sessionId;
  state.value.status = "running";
  state.value.progress = state.value.currentStory
    ? `Launched ${state.value.currentStory.id}: ${state.value.currentStory.title}`
    : `Launched iteration ${iteration}`;
  replaceRun(reservationRunId, {
    iteration,
    sessionId: response.sessionId,
    runId: response.runId,
    status: "launched",
    summary: state.value.progress,
    finishedAt: new Date().toISOString(),
  });

  await appendProgress([
    `## Controller Iteration ${iteration}`,
    "",
    `Session: ${response.sessionId}`,
    `Run: ${response.runId}`,
    "Status: launched",
    "",
    state.value.progress,
  ].join("\n"));

  await saveState();
  await persistLoopStatus(state.value.status);
  await refreshSelectedLoopFiles();
  startPolling();
}

async function startLoop() {
  if (!canRun.value) return;
  await loadSelectedLoop();
  stopRequested.value = false;
  state.value.lastError = "";
  await saveState();

  try {
    if (state.value.iteration >= state.value.maxIterations) {
      state.value.status = "paused";
      state.value.lastError = tr.value.maxIterationsReached;
      await saveState();
      await persistLoopStatus("paused");
      return;
    }
    await runOneIteration();
  } catch (error) {
    state.value.status = "error";
    state.value.lastError = error instanceof Error ? error.message : String(error);
    await saveState();
    await persistLoopStatus("error");
  } finally {
    await loadLoops();
  }
}

async function pauseLoop() {
  if (state.value.status === "running") {
    stopRequested.value = true;
    stopPolling();
    state.value.status = "paused";
    await saveState();
    await persistLoopStatus("paused");
  }
}

async function resetLoop() {
  if (!selectedLoopId.value) return;
  stopRequested.value = false;
  const locale = state.value.locale;
  const model = state.value.model;
  const maxIterations = state.value.maxIterations;
  const autoArchiveOnComplete = state.value.autoArchiveOnComplete;
  state.value = {
    ...emptyState(selectedLoopId.value, selectedLoopDir.value),
    locale,
    model,
    maxIterations,
    autoArchiveOnComplete,
  };
  await saveState();
  await persistLoopStatus("ready");
  await loadLoops();
}

async function openSession() {
  if (state.value.sessionId) {
    await view.session.show(state.value.sessionId);
  }
}

onMounted(() => {
  void loadLoops().then(loadModels).then(() => {
    startPolling();
  });
});

onUnmounted(() => {
  stopPolling();
});
</script>

<template>
  <main class="view-shell ralph-loop-view" data-locus-template="blank">
    <header class="view-toolbar">
      <div class="toolbar-title">
        <span>Ralph Loop</span>
        <small>{{ statusText }}</small>
      </div>
      <div class="toolbar-actions">
        <label class="locale-switch">
          <span>{{ tr.language }}</span>
          <select v-model="state.locale" :disabled="busy" @change="saveState">
            <option value="zh">中文</option>
            <option value="en">English</option>
          </select>
        </label>
        <label class="archive-toggle">
          <input v-model="state.autoArchiveOnComplete" type="checkbox" :disabled="busy" @change="saveState" />
          <span>{{ tr.autoArchive }}</span>
        </label>
        <button :disabled="busy" @click="loadLoops">{{ tr.refresh }}</button>
        <button :disabled="busy || state.sessionIds.length === 0" @click="archiveBatchFromUi">{{ tr.archiveBatch }}</button>
        <button :disabled="busy || !state.sessionId" @click="openSession">{{ tr.openSession }}</button>
        <button :disabled="!canRun" @click="startLoop">{{ tr.start }}</button>
        <button :disabled="!busy" @click="pauseLoop">{{ tr.pause }}</button>
        <button :disabled="busy || !selectedLoop" @click="resetLoop">{{ tr.reset }}</button>
      </div>
    </header>

    <section class="view-content">
      <section class="control-panel">
        <div class="control-grid">
          <label>
            <span>{{ tr.loop }}</span>
            <select v-model="selectedLoopId" :disabled="busy" @change="selectLoop">
              <option v-if="loops.length === 0" value="">{{ tr.noLoop }}</option>
              <option v-for="loop in loops" :key="loop.id" :value="loop.id">
                {{ loop.title }} · {{ loop.status }} · {{ loop.doneStories }}/{{ loop.totalStories }}
              </option>
            </select>
          </label>
          <label>
            <span>{{ tr.branch }}</span>
            <input :value="branchName || '-'" disabled />
          </label>
          <label>
            <span>{{ tr.stories }}</span>
            <input :value="storyText" disabled />
          </label>
        </div>
        <label>
          <span>{{ tr.currentStory }}</span>
          <input :value="state.currentStory ? `${state.currentStory.id} · ${state.currentStory.title}` : tr.noCurrentStory" disabled />
        </label>
        <div class="control-grid">
          <label>
            <span>{{ tr.model }}</span>
            <select v-model="state.model" :disabled="busy || !selectedLoop" @change="saveState">
              <option v-for="option in modelOptions" :key="option.id" :value="option.id">
                {{ modelLabel(option) }}
              </option>
            </select>
          </label>
          <label>
            <span>{{ tr.maxIterations }}</span>
            <input v-model.number="state.maxIterations" :disabled="busy || !selectedLoop" type="number" min="1" max="200" @change="saveState" />
          </label>
          <label>
            <span>{{ tr.session }}</span>
            <input :value="state.sessionId || tr.newSession" disabled />
          </label>
        </div>
      </section>

      <section v-if="state.lastError" class="notice error">{{ state.lastError }}</section>
      <section v-if="modelLoadError" class="notice error">{{ tr.modelLoadFailed }}{{ modelLoadError }}</section>
      <section v-if="loopLoadError" class="notice error">{{ tr.loopLoadFailed }}{{ loopLoadError }}</section>

      <section class="progress-panel">
        <div class="panel-heading">
          <span>{{ tr.progress }}</span>
          <small>{{ progressPath || rootPath }}</small>
        </div>
        <pre>{{ progressLog || state.progress || tr.noProgress }}</pre>
      </section>

      <section class="runs-panel">
        <div class="panel-heading">
          <span>{{ tr.runs }}</span>
          <small>{{ tr.runCount(state.runs.length) }}</small>
        </div>
        <div v-if="state.runs.length === 0" class="empty">{{ tr.noRuns }}</div>
        <article v-for="run in state.runs" :key="run.runId" class="run-row">
          <div class="run-meta">
            <strong>#{{ run.iteration }}</strong>
            <span>{{ run.status }}</span>
            <span v-if="state.archivedSessionIds.includes(run.sessionId)">{{ tr.archived }}</span>
            <small>{{ run.finishedAt }}</small>
          </div>
          <p>{{ run.summary || tr.noSummary }}</p>
        </article>
      </section>
    </section>
  </main>
</template>
