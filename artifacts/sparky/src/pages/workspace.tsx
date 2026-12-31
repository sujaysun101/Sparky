import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetWorkspace,
  getGetWorkspaceQueryKey,
  getListProjectsQueryKey,
  useSaveDraft,
  useUpdateTask,
  useStartRun,
  useGetRun,
  getGetRunQueryKey,
  useRetryRun,
  useAcknowledgeRun,
  useGetProjectFile,
  getGetProjectFileQueryKey,
  useCreateProjectFile,
  useUpdateProjectFile,
  useDeleteProjectFile,
  useGetAssistStatus,
  getGetAssistStatusQueryKey,
  useImportGithubRepo,
  useGetAccount,
  getGetAccountQueryKey,
  type Run,
  type RunInputMode,
  type Workspace,
  type Task,
  type ProjectFile,
} from "@workspace/api-client-react";
import { ArrowLeft, Check, CloudOff, Loader2, RotateCw, Activity, ListChecks, Code2, MessageSquare, AlertTriangle, BookOpen, Circle, Undo2, Braces, FileCode2, ListTree, FolderTree, PanelLeft, PanelRight, Coins, ShieldCheck, Gauge } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { CodeEditor } from "@/components/code-editor";
import { EditorTabs, FileTree } from "@/components/project-files";
import { TutorPanel } from "@/components/tutor-panel";
import { SettingsControls } from "@/components/settings-modal";
import { playCompletionChime, useSettings } from "@/lib/settings";
import { TracePanel } from "@/components/trace-panel";
import { Logo } from "@/pages/home";
import { errMsg, newKey, readBackup, writeBackup } from "@/lib/sparky";
import { modelLabel } from "@/lib/ai-models";

type Tab = "plan" | "code" | "tutor" | "how";
type SaveState = "idle" | "unsaved" | "saving" | "saved" | "failed";
const TERMINAL = ["completed", "failed", "interrupted"];
const NO_FILES: ProjectFile[] = [];

export default function WorkspacePage({ projectIdOverride }: { projectIdOverride?: string } = {}) {
  const params = useParams<{ id: string }>();
  const projectId = projectIdOverride ?? params.id ?? "";
  const qc = useQueryClient();
  const wsKey = getGetWorkspaceQueryKey(projectId);
  const ws = useGetWorkspace(projectId, { query: { enabled: !!projectId, queryKey: wsKey } });
  const assistKey = getGetAssistStatusQueryKey();
  const assist = useGetAssistStatus({ query: { queryKey: assistKey, enabled: !!projectId } });
  const accountKey = getGetAccountQueryKey();
  const account = useGetAccount({ query: { queryKey: accountKey } });
  const importRepo = useImportGithubRepo();
  const saveDraft = useSaveDraft();
  const updateTask = useUpdateTask();
  const startRun = useStartRun();
  const retryRun = useRetryRun();
  const ackRun = useAcknowledgeRun();
  const createFile = useCreateProjectFile();
  const updateFile = useUpdateProjectFile();
  const deleteFile = useDeleteProjectFile();

  const [tab, setTab] = useState<Tab>("code");
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);

  /* ---------- project files + autosave ---------- */
  const files = ws.data?.files ?? NO_FILES;
  const [activePath, setActivePath] = useState<string | null>(null);
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const activeFile = files.find((f) => f.path === activePath) ?? null;
  const fileQ = useGetProjectFile(projectId, activeFile?.id ?? "", {
    query: { enabled: !!activeFile, queryKey: getGetProjectFileQueryKey(projectId, activeFile?.id ?? "") },
  });

  const [code, setCode] = useState("");
  const [cursorPosition, setCursorPosition] = useState(0);
  const [aiUndoAvailable, setAiUndoAvailable] = useState(false);
  const aiUndo = useRef<{ before: string; after: string } | null>(null);
  const [editorNotice, setEditorNotice] = useState("");
  const [question, setQuestion] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [simSave, setSimSave] = useState(false);
  const [restored, setRestored] = useState(false);
  const [localBackup, setLocalBackup] = useState(true);
  const simSaveRef = useRef(false);
  simSaveRef.current = simSave;
  const initFor = useRef<string | null>(null);
  const loadedFile = useRef<string | null>(null);
  const pickedInitial = useRef(false);
  const latest = useRef({ code: "", question: "" });
  const timer = useRef<number | undefined>(undefined);
  const seq = useRef(0);
  const saveFn = useRef(saveDraft.mutateAsync);
  const updateFileFn = useRef(updateFile.mutateAsync);
  const saving = useRef(false);
  saveFn.current = saveDraft.mutateAsync;
  updateFileFn.current = updateFile.mutateAsync;
  const activeFileRef = useRef<ProjectFile | null>(null);
  activeFileRef.current = activeFile;

  const doSave = useCallback(async (): Promise<boolean> => {
    window.clearTimeout(timer.current);
    // Serialize saves so an older slow write cannot overwrite a newer buffer.
    if (saving.current) {
      timer.current = window.setTimeout(() => void doSave(), 400);
      return false;
    }
    saving.current = true;
    const snap = { ...latest.current };
    const file = activeFileRef.current;
    const my = ++seq.current;
    setSaveState("saving");
    try {
      if (file) {
        const saved = await updateFileFn.current({ projectId, fileId: file.id, data: { content: snap.code } });
        if (my !== seq.current) return false;
        qc.setQueryData(getGetProjectFileQueryKey(projectId, file.id), saved);
        qc.setQueryData<Workspace>(wsKey, (old) => (old ? {
          ...old,
          files: old.files.map((f) => (f.id === file.id
            ? { ...f, size: new TextEncoder().encode(snap.code).length, updatedAt: saved.updatedAt }
            : f)),
        } : old));
      }
      const d = await saveFn.current({ projectId, data: { ...snap, simulateSaveFailure: simSaveRef.current || undefined } });
      if (my !== seq.current) return false;
      const stillActive = activeFileRef.current?.path;
      const clean = latest.current.code === snap.code && latest.current.question === snap.question;
      setLocalBackup(writeBackup(projectId, { ...latest.current, path: stillActive, dirty: !clean, at: Date.now() }));
      setSaveState(clean ? "saved" : "unsaved");
      setSaveError(null);
      setSavedAt(d.updatedAt);
      qc.setQueryData<Workspace>(wsKey, (old) => (old ? { ...old, draft: d } : old));
      return true;
    } catch (e) {
      if (my !== seq.current) return false;
      setSaveState("failed");
      setSaveError(errMsg(e));
      return false;
    } finally {
      saving.current = false;
    }
  }, [projectId, qc, wsKey]);

  const schedule = useCallback(
    (next: { code: string; question: string }) => {
      latest.current = next;
      setLocalBackup(writeBackup(projectId, { ...next, path: activeFileRef.current?.path, dirty: true, at: Date.now() }));
      setSaveState("unsaved");
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void doSave(), 900);
    },
    [projectId, doSave],
  );

  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    if (!ws.data) return;
    if (activePath && files.some((f) => f.path === activePath)) return;
    if (pickedInitial.current || files.length === 0) return;
    pickedInitial.current = true;
    setActivePath(files[0].path);
    setOpenTabs([files[0].path]);
  }, [ws.data, files, activePath]);

  useEffect(() => {
    const data = ws.data;
    if (!data || initFor.current === projectId) return;
    const switched = initFor.current !== null;
    initFor.current = projectId;
    if (switched) {
      // A different project may reuse the same file path (for example main.py),
      // so clear the loaded-file marker or the new project's content is skipped.
      loadedFile.current = null;
      pickedInitial.current = false;
      setActivePath(null);
      setOpenTabs([]);
      setCode("");
      setRestored(false);
      latest.current = { code: "", question: data.draft.question };
    }
    setQuestion(data.draft.question);
    latest.current = { code: latest.current.code, question: data.draft.question };
  }, [ws.data, projectId]);

  useEffect(() => {
    const data = fileQ.data;
    if (!activeFile || !data || data.id !== activeFile.id) return;
    if (loadedFile.current === activeFile.path) return;
    loadedFile.current = activeFile.path;
    const backup = readBackup(projectId);
    const useBackup = !!backup?.dirty && backup.path === activeFile.path && backup.code !== data.content;
    const content = useBackup ? backup!.code : data.content;
    setCode(content);
    latest.current = { code: content, question: latest.current.question };
    setSavedAt(data.updatedAt);
    setSaveState("saved");
    setRestored(useBackup);
    if (useBackup) schedule({ code: content, question: latest.current.question });
  }, [activeFile, fileQ.data, projectId, schedule]);

  const selectPath = async (path: string) => {
    if (path === activePath) return;
    if (saveState === "unsaved" || saveState === "failed") {
      if (!(await doSave())) return;
    }
    loadedFile.current = null;
    setFileError(null);
    setActivePath(path);
    setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
  };

  const closeTab = (path: string) => {
    setOpenTabs((prev) => prev.filter((p) => p !== path));
    if (path !== activePath) return;
    const remaining = files.find((f) => f.path !== path);
    if (remaining) void selectPath(remaining.path);
    else {
      loadedFile.current = null;
      setActivePath(null);
      setCode("");
      latest.current = { code: "", question: latest.current.question };
    }
  };

  async function createProjectFile(path: string) {
    setFileError(null);
    try {
      const created = await createFile.mutateAsync({ projectId, data: { path } });
      await qc.invalidateQueries({ queryKey: wsKey });
      loadedFile.current = null;
      setActivePath(created.path);
      setOpenTabs((prev) => (prev.includes(created.path) ? prev : [...prev, created.path]));
      setCode("");
      latest.current = { code: "", question: latest.current.question };
      setSaveState("idle");
    } catch (e) {
      throw new Error(errMsg(e));
    }
  }

  async function removeProjectFile(path: string) {
    const target = files.find((f) => f.path === path);
    if (!target) return;
    setFileError(null);
    try {
      await deleteFile.mutateAsync({ projectId, fileId: target.id });
      await qc.invalidateQueries({ queryKey: wsKey });
      setOpenTabs((prev) => prev.filter((p) => p !== path));
      if (path === activePath) {
        loadedFile.current = null;
        setActivePath(null);
        setCode("");
        latest.current = { code: "", question: latest.current.question };
      }
    } catch (e) {
      throw new Error(errMsg(e));
    }
  }

  async function importFromGithub(repo: string): Promise<string> {
    setFileError(null);
    try {
      const result = await importRepo.mutateAsync({ projectId, data: { repo } });
      await qc.invalidateQueries({ queryKey: wsKey });
      const first = result.imported[0]?.path;
      if (first) {
        loadedFile.current = null;
        setActivePath(first);
        setOpenTabs((prev) => (prev.includes(first) ? prev : [...prev, first]));
      }
      const skipped = result.skipped.length;
      return `Imported ${result.imported.length} file${result.imported.length === 1 ? "" : "s"} from ${result.repo}@${result.ref}${skipped ? ` · ${skipped} skipped` : ""}.`;
    } catch (e) {
      throw new Error(errMsg(e));
    }
  }

  const onCode = (v: string) => {
    aiUndo.current = null;
    setAiUndoAvailable(false);
    setCode(v);
    schedule({ code: v, question: latest.current.question });
  };
  const applyCodeExample = (example: string, action: "insert" | "replace") => {
    const before = latest.current.code;
    const at = Math.max(0, Math.min(cursorPosition, before.length));
    const prefix = before.slice(0, at);
    const suffix = before.slice(at);
    const needsLeadingNewline =
      action === "insert" && prefix.length > 0 && !prefix.endsWith("\n") && !example.startsWith("\n");
    const needsTrailingNewline =
      action === "insert" && suffix.length > 0 && !suffix.startsWith("\n") && !example.endsWith("\n");
    const inserted = `${needsLeadingNewline ? "\n" : ""}${example}${needsTrailingNewline ? "\n" : ""}`;
    const next = action === "replace" ? example : `${prefix}${inserted}${suffix}`;
    aiUndo.current = { before, after: next };
    setAiUndoAvailable(true);
    setEditorNotice(action === "replace" ? "AI suggestion replaced the draft." : "AI suggestion inserted at the cursor.");
    setCode(next);
    const nextCursor = action === "replace" ? example.length : at + inserted.length;
    setCursorPosition(nextCursor);
    schedule({ code: next, question: latest.current.question });
  };
  const undoAiEdit = () => {
    const snapshot = aiUndo.current;
    if (!snapshot || latest.current.code !== snapshot.after) return;
    aiUndo.current = null;
    setAiUndoAvailable(false);
    setCode(snapshot.before);
    setCursorPosition(snapshot.before.length);
    setEditorNotice("Last AI edit undone. Your earlier draft is restored.");
    schedule({ code: snapshot.before, question: latest.current.question });
  };
  const onQuestion = (v: string) => { setQuestion(v); schedule({ code: latest.current.code, question: v }); };

  /* ---------- tasks ---------- */
  const allTasks = useMemo(() => ws.data?.milestones.flatMap((m) => m.tasks) ?? [], [ws.data]);
  const [taskId, setTaskId] = useState<string | null>(null);
  const currentTask: Task | undefined = allTasks.find((t) => t.id === taskId) ?? allTasks.find((t) => !t.completed) ?? allTasks[0];
  const [taskError, setTaskError] = useState<string | null>(null);

  async function toggleTask(t: Task) {
    setTaskError(null);
    try {
      await updateTask.mutateAsync({ projectId, taskId: t.id, data: { completed: !t.completed } });
      await qc.invalidateQueries({ queryKey: wsKey });
      qc.invalidateQueries({ queryKey: getListProjectsQueryKey() });
    } catch (e) {
      setTaskError(errMsg(e));
    }
  }

  /* ---------- runs ---------- */
  const runs = useMemo(() => [...(ws.data?.runs ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [ws.data]);
  const [selRun, setSelRun] = useState<string | null>(null);
  const runId = selRun ?? runs[0]?.id ?? null;
  const [live, setLive] = useState(false);
  const runQ = useGetRun(runId ?? "", {
    query: {
      enabled: !!runId,
      queryKey: getGetRunQueryKey(runId ?? ""),
      refetchInterval: (q) => (live || (q.state.data && TERMINAL.includes(q.state.data.status)) ? false : 3000),
    },
  });
  const run = runQ.data;

  useEffect(() => {
    if (!runId) return;
    if (run && TERMINAL.includes(run.status)) return;
    const es = new EventSource(`/api/runs/${runId}/events`, { withCredentials: true });
    es.onopen = () => setLive(true);
    es.onerror = () => setLive(false); // browser reconnects; polling covers the gap
    es.addEventListener("run", (ev) => {
      try {
        const r = JSON.parse((ev as MessageEvent).data) as Run;
        qc.setQueryData(getGetRunQueryKey(r.id), r);
        if (TERMINAL.includes(r.status)) { es.close(); setLive(false); }
      } catch {
        /* ignore malformed snapshot */
      }
    });
    return () => { es.close(); setLive(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, run?.status, qc]);

  const { settings } = useSettings();
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [failedRunId, setFailedRunId] = useState<string | null>(null);
  const [simAi, setSimAi] = useState(false);
  const [mode, setMode] = useState<RunInputMode>(() => settings.defaultTutorMode);
  const lastSend = useRef<{ key: string; question: string; code: string; openPath?: string; simulated: boolean; mode: RunInputMode; taskId?: string; runId?: string; clear: boolean } | null>(null);
  const handled = useRef(new Set<string>());

  useEffect(() => {
    if (!run || !TERMINAL.includes(run.status)) return;
    const tag = `${run.id}:${run.attempt}:${run.status}`;
    if (handled.current.has(tag)) return;
    handled.current.add(tag);
    qc.invalidateQueries({ queryKey: getGetWorkspaceQueryKey(projectId) });
    qc.invalidateQueries({ queryKey: getListProjectsQueryKey() });
    qc.invalidateQueries({ queryKey: assistKey });
    if (lastSend.current?.runId === run.id) {
      setSending(false);
      if (run.status === "completed") {
        if (settings.soundOnComplete) playCompletionChime();
        if (lastSend.current.clear && latest.current.question === lastSend.current.question) { setQuestion(""); schedule({ code: latest.current.code, question: "" }); }
        lastSend.current = null;
        setSendError(null);
        setFailedRunId(null);
      } else {
        setSendError(`Tutor run ${run.status}: ${run.error ?? "no details"}.`);
        setFailedRunId(run.id);
      }
    }
  }, [run, projectId, qc, schedule]);

  const acked = useRef(new Set<string>());
  const ackFn = useRef(ackRun.mutateAsync);
  ackFn.current = ackRun.mutateAsync;
  const runsRef = useRef(runs);
  runsRef.current = runs;
  const onRendered = useCallback((ids: string[]) => {
    for (const id of ids) {
      if (acked.current.has(id)) continue;
      const cached = qc.getQueryData<Run>(getGetRunQueryKey(id)) ?? runsRef.current.find((r) => r.id === id);
      if (!cached || cached.status !== "completed") continue;
      if (cached.events.some((e) => e.step === "display" && e.status === "completed")) continue;
      acked.current.add(id);
      ackFn.current({ runId: id })
        .then((r) => qc.setQueryData(getGetRunQueryKey(r.id), r))
        .catch(() => acked.current.delete(id));
    }
  }, [qc]);

  async function retry(id: string) {
    setSendError(null);
    try {
      const r = await retryRun.mutateAsync({ runId: id });
      qc.setQueryData(getGetRunQueryKey(r.id), r);
      setSelRun(r.id);
      qc.invalidateQueries({ queryKey: assistKey });
      if (lastSend.current?.runId === r.id) setSending(true);
      setFailedRunId(null);
    } catch (e) {
      setSendError(errMsg(e));
    }
  }

  async function send(q: string, m: RunInputMode, clear: boolean) {
    if (sending || !q.trim()) return;
    const prev = lastSend.current;
    const same = prev && prev.question === q && prev.code === latest.current.code && prev.openPath === activeFile?.path && prev.simulated === simAi && prev.mode === m && prev.taskId === currentTask?.id;
    if (same && prev.runId) return retry(prev.runId);
    const key = same ? prev.key : newKey();
    lastSend.current = { key, question: q, code: latest.current.code, openPath: activeFile?.path, simulated: simAi, mode: m, taskId: currentTask?.id, clear };
    setSending(true);
    setSendError(null);
    setFailedRunId(null);
    try {
      const r = await startRun.mutateAsync({
        projectId,
        data: { question: q, code: latest.current.code, mode: m, taskId: currentTask?.id, openPath: activeFile?.path, idempotencyKey: key, simulateFailure: simAi || undefined },
      });
      lastSend.current.runId = r.id;
      qc.setQueryData(getGetRunQueryKey(r.id), r);
      setSelRun(r.id);
      qc.invalidateQueries({ queryKey: getGetWorkspaceQueryKey(projectId) });
      qc.invalidateQueries({ queryKey: assistKey });
    } catch (e) {
      setSending(false);
      const status = (e as { status?: number }).status;
      setSendError(status === 402 || status === 403 ? errMsg(e) : `Couldn't reach the tutor: ${errMsg(e)}.`);
    }
  }

  function explainConcept(name: string, why: string) {
    setMode("explain");
    setTab("tutor");
    void send(`Explain the concept "${name}" for my current task "${currentTask?.title ?? ""}". Context: ${why}`, "explain", false);
  }

  /* ---------- views ---------- */
  if (ws.isLoading) return <WorkspaceSkeleton />;
  if (ws.isError || !ws.data) {
    return (
      <div className="grid min-h-[100dvh] place-items-center p-6 grid-paper">
        <div role="alert" className="max-w-sm rounded-xl border border-card-border bg-card p-6 text-center">
          <AlertTriangle className="mx-auto h-6 w-6 text-destructive" aria-hidden />
          <h1 className="font-display mt-2 text-xl font-bold">Couldn't open this project</h1>
          <p className="mt-1 text-sm text-muted-foreground">{errMsg(ws.error)}</p>
          <div className="mt-4 flex justify-center gap-2">
            <button data-testid="button-retry-workspace" onClick={() => ws.refetch()} className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground"><RotateCw className="h-4 w-4" aria-hidden /> Retry</button>
            <Link href="/workspace" className="rounded-md border border-border px-3 py-1.5 text-sm">All projects</Link>
          </div>
        </div>
      </div>
    );
  }

  const { project, milestones, messages } = ws.data;
  const done = allTasks.filter((t) => t.completed).length;
  const pairedMobile = tab === "code" || tab === "tutor";
  const show = (t: Tab) => ((tab === t || ((t === "code" || t === "tutor") && pairedMobile)) ? "flex" : "hidden") + " lg:flex";
  const runActive = run?.status === "running";

  return (
    <div className="flex h-[100dvh] flex-col">
      <header className="flex items-center gap-3 border-b border-border bg-card px-4 py-2.5">
        <Link href="/workspace" aria-label="Back to dashboard" data-testid="link-back" className="rounded p-1 hover:bg-muted"><ArrowLeft className="h-4 w-4" /></Link>
        <div className="hidden sm:block"><Logo /></div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-medium" data-testid="text-project-title">{project.title}</h1>
          <p className="font-mono text-[11px] text-muted-foreground">
            {project.language} · {project.level} · {project.planSource === "curated" ? "curated plan" : "AI plan · may need verification"}
            {project.aiModel ? ` · ${modelLabel(project.aiProvider, project.aiModel)}` : ""}
          </p>
        </div>
        <SettingsControls compact />
        <button
          data-testid="button-how-it-works"
          onClick={() => {
            setTab("how");
            const el = document.getElementById("how");
            el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
            el?.closest("section")?.querySelector("button")?.focus();
          }}
          className="inline-flex items-center gap-1.5 rounded-md border border-secondary-foreground/25 bg-secondary px-2.5 py-1.5 text-xs font-medium text-secondary-foreground transition-colors hover:bg-secondary/80"
        >
          {runActive ? <span className="pulse-dot h-2 w-2 rounded-full bg-primary" aria-hidden /> : <Activity className="h-3.5 w-3.5" aria-hidden />}
          How it works{runActive ? " (live)" : ""}
        </button>
      </header>

      <nav aria-label="Workspace sections" className="grid grid-cols-3 border-b border-border bg-card lg:hidden" role="tablist">
        {([["plan", "Plan", ListChecks], ["code", "Pair", Code2], ["how", "How", Activity]] as const).map(([id, label, Icon]) => (
          <button key={id} role="tab" aria-selected={id === "code" ? pairedMobile : tab === id} data-testid={`tab-${id}`} onClick={() => setTab(id)}
            className={`flex items-center justify-center gap-1 py-2.5 text-xs font-medium ${tab === id ? "border-b-2 border-primary text-foreground" : "text-muted-foreground"}`}>
            <Icon className="h-3.5 w-3.5" aria-hidden /> {label}
          </button>
        ))}
      </nav>

      <div className="flex min-h-0 flex-1">
        {/* Activity bar: the VS Code-style rail. It switches panels rather than
            hiding work behind modal chrome. */}
        <nav aria-label="Activity" className="hidden w-11 shrink-0 flex-col items-center gap-1 border-r border-border bg-[hsl(222_22%_12%)] py-2 lg:flex">
          {([
            ["plan", "Plan", ListTree, leftOpen, () => setLeftOpen((v) => !v)],
            ["code", "Explorer", FolderTree, tab === "code", () => { setTab("code"); setRightOpen(false); }],
            ["tutor", "Tutor", MessageSquare, rightOpen, () => setRightOpen((v) => !v)],
            ["how", "Trace", Activity, tab === "how", () => setTab(tab === "how" ? "code" : "how")],
          ] as const).map(([id, label, Icon, active, onClick]) => (
            <button
              key={id}
              type="button"
              onClick={onClick}
              aria-label={label}
              aria-pressed={active}
              title={label}
              className={`grid h-9 w-9 place-items-center rounded-md ${active ? "bg-white/10 text-[hsl(14_78%_65%)]" : "text-white/45 hover:bg-white/5 hover:text-white/80"}`}
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden />
            </button>
          ))}
          <div className="mt-auto flex flex-col items-center gap-1">
            <Link href="/account" aria-label="Usage" title="Usage" className="grid h-9 w-9 place-items-center rounded-md text-white/45 hover:bg-white/5 hover:text-white/80"><Gauge className="h-[18px] w-[18px]" aria-hidden /></Link>
            <Link href="/pricing" aria-label="Plans" title="Plans" className="grid h-9 w-9 place-items-center rounded-md text-white/45 hover:bg-white/5 hover:text-white/80"><Coins className="h-[18px] w-[18px]" aria-hidden /></Link>
            <button type="button" onClick={() => { setLeftOpen((v) => !v); setRightOpen((v) => !v); }} aria-label="Toggle side panels" title="Toggle side panels" className="grid h-9 w-9 place-items-center rounded-md text-white/45 hover:bg-white/5 hover:text-white/80">
              {leftOpen || rightOpen ? <PanelLeft className="h-[18px] w-[18px]" aria-hidden /> : <PanelRight className="h-[18px] w-[18px]" aria-hidden />}
            </button>
          </div>
        </nav>

        <div
          className="grid min-h-0 flex-1 auto-rows-max grid-cols-1 overflow-y-auto lg:auto-rows-fr lg:overflow-hidden lg:grid-cols-[var(--sparky-cols)]"
          style={{ ["--sparky-cols" as string]: `${leftOpen ? 260 : 0}px minmax(0,1fr) ${rightOpen ? 390 : 0}px` }}
        >
        {/* plan */}
        <aside aria-label="Milestones" className={`${show("plan")} ${leftOpen ? "" : "lg:invisible"} min-h-[calc(100dvh-7rem)] flex-col overflow-hidden border-r border-border bg-sidebar lg:min-h-0`}>
          <div className="border-b border-border px-4 py-3">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-base font-bold">Milestones</h2>
              <span className="font-mono text-[11px] text-muted-foreground">{done}/{allTasks.length}</span>
            </div>
            <div className="mt-2 h-1 rounded bg-muted"><div className="h-1 rounded bg-primary transition-transform" style={{ width: `${allTasks.length ? (done / allTasks.length) * 100 : 0}%` }} /></div>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-2">
            {taskError && <p role="alert" className="m-2 rounded bg-destructive/10 p-2 text-xs text-destructive">{taskError}</p>}
            {milestones.length === 0 ? <p className="p-3 text-sm text-muted-foreground">No milestones in this plan.</p> : milestones.map((m, mi) => (
              <div key={m.id} className="mb-3">
                <p className="px-2 py-1 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">{String(mi + 1).padStart(2, "0")} · {m.title}</p>
                <ul>
                  {m.tasks.map((t) => {
                    const cur = currentTask?.id === t.id;
                    return (
                      <li key={t.id} className={`flex items-start gap-2 rounded-md px-2 py-1.5 ${cur ? "bg-card shadow-sm ring-1 ring-primary/30" : ""}`}>
                        <button aria-label={`Mark "${t.title}" as ${t.completed ? "not done" : "done"}`} data-testid={`checkbox-task-${t.id}`} onClick={() => toggleTask(t)} disabled={updateTask.isPending}
                          className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border ${t.completed ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card"}`}>
                          {t.completed && <Check className="h-3 w-3" aria-hidden />}
                        </button>
                        <button data-testid={`button-task-${t.id}`} aria-current={cur ? "step" : undefined} onClick={() => { setTaskId(t.id); setTab("code"); }}
                          className={`text-left text-sm ${t.completed ? "text-muted-foreground line-through" : ""}`}>{t.title}</button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </aside>

        {/* center */}
        <div className={`${pairedMobile || tab === "how" ? "flex" : "hidden"} min-h-[55dvh] flex-col lg:min-h-0 lg:flex`}>
          <div className={`${show("code")} min-h-[55dvh] flex-1 flex-col lg:min-h-0`}>
            {currentTask && (
              <div className="border-b border-border bg-card px-4 py-3">
                <p className="font-mono text-[11px] uppercase tracking-wider text-primary">Current task</p>
                <h2 className="font-display text-lg font-bold" data-testid="text-current-task">{currentTask.title}</h2>
                <p className="mt-0.5 text-sm text-muted-foreground">{currentTask.description}</p>
                {currentTask.concepts.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Concepts in this task">
                    {currentTask.concepts.map((c) => (
                      <li key={c.name} className="max-w-xs">
                        <button data-testid={`button-concept-${c.name}`} onClick={() => explainConcept(c.name, c.why)} disabled={sending} title={c.why}
                          className="group inline-flex items-center gap-1 rounded border border-secondary-foreground/20 bg-secondary px-2 py-0.5 text-xs text-secondary-foreground hover:-translate-y-px transition-transform disabled:opacity-50">
                          <BookOpen className="h-3 w-3" aria-hidden /> {c.name} <span className="text-[10px] opacity-60">explain</span>
                        </button>
                        <p className="mt-1 text-xs text-muted-foreground">{c.why}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3 border-b border-white/5 bg-[hsl(222_20%_18%)] px-4 py-1.5 font-mono text-[11px] text-white/60">
              <span className="inline-flex min-w-0 items-center gap-1.5" title={activeFile?.path}>
                <Braces className="h-3 w-3 shrink-0 text-[hsl(14_78%_65%)]" aria-hidden />
                <span className="truncate">{activeFile?.path ?? `${project.language} · no file selected`}</span>
                <span className="shrink-0 text-white/35">· not executed</span>
              </span>
              {aiUndoAvailable && <button type="button" data-testid="button-undo-ai-edit" onClick={undoAiEdit} className="inline-flex items-center gap-1 rounded border border-white/15 px-2 py-1 text-[11px] text-white/85 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"><Undo2 className="h-3 w-3" aria-hidden /> Undo AI edit</button>}
              <span role="status" aria-live="polite" data-testid="status-editor-ai-edit" className="sr-only">{editorNotice}</span>
              <SaveBadge state={saveState} savedAt={savedAt} error={saveError} onRetry={() => void doSave()} localBackup={localBackup} />
              {restored && <span className="text-[hsl(42_80%_65%)]">restored unsaved backup</span>}
              {fileError && <span role="alert" className="text-[hsl(356_80%_70%)]">{fileError}</span>}
              <label className="ml-auto flex items-center gap-1.5">
                <input type="checkbox" data-testid="checkbox-simulate-save-failure" checked={simSave} onChange={(e) => setSimSave(e.target.checked)} />
                Simulate save failure
              </label>
            </div>
            <EditorTabs tabs={openTabs} activePath={activePath} onSelect={(path) => void selectPath(path)} onClose={closeTab} />
            <div className="flex min-h-0 flex-1">
              <FileTree
                files={files}
                activePath={activePath}
                onSelect={(path) => void selectPath(path)}
                onCreate={createProjectFile}
                onDelete={removeProjectFile}
                onImport={importFromGithub}
                busy={createFile.isPending || deleteFile.isPending}
              />
              {activeFile ? (
                <CodeEditor value={code} onChange={onCode} language={activeFile.language} path={activeFile.path} cursorPosition={cursorPosition} onCursorChange={setCursorPosition} />
              ) : (
                <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 bg-[hsl(222_22%_14%)] p-6 text-center">
                  <FileCode2 className="h-6 w-6 text-white/40" aria-hidden />
                  <p className="text-sm text-white/70">This project has no saved files yet.</p>
                  <p className="max-w-xs text-xs text-white/40">Use <span className="font-mono text-white/70">New</span> in the file panel to create your first file. Your tutor sees every file's map and the file you have open.</p>
                </div>
              )}
            </div>
          </div>
          <div className={`${show("how")} min-h-[55dvh] flex-col border-t border-border bg-card lg:h-[38%] lg:min-h-0 lg:flex-none lg:flex-1`}>
            <TracePanel run={run} runs={runs} selectedId={runId} onSelect={setSelRun} onRetry={(id) => void retry(id)} retrying={retryRun.isPending} live={live} busy={sending} />
          </div>
        </div>

        {/* tutor */}
        <div className={`${show("tutor")} ${rightOpen ? "" : "lg:invisible"} min-h-[55dvh] flex-col overflow-hidden border-l border-border bg-background lg:min-h-0`}>
          <TutorPanel
            messages={messages}
            question={question}
            onQuestion={onQuestion}
            mode={mode}
            onMode={setMode}
            onSend={() => void send(question, mode, true)}
            sending={sending}
            simulateFailure={simAi}
            onSimulateFailure={setSimAi}
            sendError={sendError}
            failedRunId={failedRunId}
            onRetry={() => failedRunId && void retry(failedRunId)}
            onRendered={onRendered}
            currentTaskTitle={currentTask?.title}
            draftLength={code.length}
            assist={assist.data ?? null}
            onApplyCode={applyCodeExample}
          />
        </div>
      </div>
      </div>

      {/* Status bar: plan, credits, identity and editor state in one strip. */}
      <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border bg-[hsl(222_22%_12%)] px-3 py-1 font-mono text-[10px] text-white/55">
        <span className="inline-flex items-center gap-1"><Code2 className="h-3 w-3" aria-hidden /> {project.language}</span>
        <span className="hidden sm:inline">{activeFile?.path ?? "no file"}</span>
        <span className="hidden md:inline">Ln {cursorPosition}</span>
        <span className="inline-flex items-center gap-1">
          <ShieldCheck className="h-3 w-3" aria-hidden />
          {account.data?.account.role === "admin" ? "admin" : "user"} · {assist.data?.plan ?? account.data?.plan.id ?? "free"}
        </span>
        <span className="inline-flex items-center gap-1">
          <Coins className="h-3 w-3" aria-hidden />
          {assist.data?.unlimited ? "unlimited credits" : `${assist.data?.available ?? "–"} credits`}
        </span>
        <span className="ml-auto inline-flex items-center gap-1">
          {saveState === "saving" ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : saveState === "saved" ? <Check className="h-3 w-3 text-[hsl(150_45%_60%)]" aria-hidden /> : <Circle className="h-2 w-2 fill-current" aria-hidden />}
          {saveState === "saved" ? "saved" : saveState === "saving" ? "saving" : "unsaved"}
        </span>
      </footer>
    </div>
  );
}

function SaveBadge({ state, savedAt, error, onRetry, localBackup }: { state: SaveState; savedAt: string | null; error: string | null; onRetry: () => void; localBackup: boolean }) {
  return (
    <span role="status" data-testid="status-save" className="flex items-center gap-1.5">
      {state === "saving" && <><Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Saving…</>}
      {state === "unsaved" && <><Circle className="h-2 w-2 fill-current" aria-hidden /> {localBackup ? "Backed up locally" : "Unsaved — browser backup unavailable; keep this tab open"}</>}
      {state === "saved" && <><Check className="h-3 w-3 text-[hsl(150_45%_60%)]" aria-hidden /> Saved{savedAt ? ` ${new Date(savedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}</>}
      {state === "failed" && (
        <span className="flex items-center gap-1.5 text-[hsl(356_80%_70%)]">
          <CloudOff className="h-3 w-3" aria-hidden /> Save failed{error ? `: ${error}` : ""} ({localBackup ? "kept locally" : "browser backup unavailable; keep this tab open"})
          <button data-testid="button-retry-save" onClick={onRetry} className="underline">Retry save</button>
        </span>
      )}
    </span>
  );
}

function WorkspaceSkeleton() {
  return (
    <div className="flex h-[100dvh] flex-col" aria-busy="true" aria-label="Loading workspace">
      <div className="h-14 border-b border-border bg-card" />
      <div className="grid flex-1 gap-0 lg:grid-cols-[290px_1fr_400px]">
        <div className="hidden space-y-2 border-r border-border p-4 lg:block">{[...Array(7)].map((_, i) => <Skeleton key={i} className="h-6" />)}</div>
        <div className="space-y-3 p-4"><Skeleton className="h-16" /><Skeleton className="h-[50vh] bg-[hsl(222_22%_14%/0.15)]" /></div>
        <div className="hidden space-y-3 border-l border-border p-4 lg:block"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
      </div>
    </div>
  );
}
