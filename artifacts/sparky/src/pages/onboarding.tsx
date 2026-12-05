import { useMemo, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListProjectsQueryKey,
  getListWorkspacesQueryKey,
  ProjectInputLanguage,
  ProjectInputLevel,
  useCreateProject,
  useListWorkspaces,
} from "@workspace/api-client-react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  Code2,
  FolderGit2,
  KeyRound,
  Loader2,
  Receipt,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Logo } from "@/pages/home";
import { errMsg } from "@/lib/sparky";
import { AI_PROVIDERS, DEFAULT_MODEL, DEFAULT_PROVIDER, providerById } from "@/lib/ai-models";

const SAMPLE_IDEA =
  "An expense tracker where I can add expenses with an amount, category and date, see a running total, and filter by category.";

const STEPS = [
  { id: "idea", label: "Project", hint: "What you want to make" },
  { id: "stack", label: "Stack", hint: "Language and level" },
  { id: "tutor", label: "Tutor", hint: "Pick an AI model" },
] as const;

const LEVELS: { id: ProjectInputLevel; label: string; blurb: string }[] = [
  { id: "beginner", label: "Beginner", blurb: "New to code, or happy to go slow." },
  { id: "intermediate", label: "Intermediate", blurb: "Comfortable with the basics." },
  { id: "advanced", label: "Advanced", blurb: "Want fewer explanations." },
];

export default function OnboardingPage() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const qc = useQueryClient();
  const create = useCreateProject();
  const workspaces = useListWorkspaces({ query: { queryKey: getListWorkspacesQueryKey() } });

  const startedFromSample = useMemo(() => new URLSearchParams(search).get("sample") === "1", [search]);
  const [step, setStep] = useState(0);
  const [idea, setIdea] = useState(startedFromSample ? SAMPLE_IDEA : "");
  const [ideaTouched, setIdeaTouched] = useState(false);
  const [language, setLanguage] = useState<ProjectInputLanguage>("JavaScript");
  const [level, setLevel] = useState<ProjectInputLevel>("beginner");
  const [provider, setProvider] = useState(DEFAULT_PROVIDER);
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [workspaceId, setWorkspaceId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const providerOption = providerById(provider);
  const selectedModel = providerOption?.models.find((m) => m.id === model);
  const isGuided = startedFromSample && !ideaTouched && idea.trim() === SAMPLE_IDEA;
  const canContinue = step === 0 ? idea.trim().length >= 5 : true;

  function next() {
    setError(null);
    if (step === 0 && idea.trim().length < 5) {
      setError("Describe your idea in at least a few words.");
      return;
    }
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  }

  function back() {
    setError(null);
    if (step === 0) {
      setLocation("/workspace");
      return;
    }
    setStep((s) => Math.max(0, s - 1));
  }

  function chooseProvider(id: string) {
    setProvider(id);
    const p = providerById(id);
    setModel(p?.models.find((m) => m.recommended)?.id ?? p?.models[0]?.id ?? "");
  }

  async function submit() {
    setError(null);
    if (idea.trim().length < 5) {
      setStep(0);
      setError("Describe your idea in at least a few words.");
      return;
    }
    try {
      const created = await create.mutateAsync({
        data: {
          idea: isGuided ? SAMPLE_IDEA : idea.trim(),
          language,
          level,
          sample: isGuided,
          ...(workspaceId ? { workspaceId } : {}),
          aiProvider: provider,
          aiModel: model,
        },
      });
      qc.invalidateQueries({ queryKey: getListProjectsQueryKey() });
      setLocation(`/projects/${created.project.id}`);
    } catch (e) {
      setError(errMsg(e));
    }
  }

  return (
    <div className="min-h-[100dvh] bg-background">
      <header className="border-b border-border/80 bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-3.5 sm:px-8">
          <div className="flex items-center gap-3">
            <Link href="/workspace" aria-label="Back to workspace" className="rounded p-1.5 hover:bg-muted">
              <ArrowLeft className="h-4 w-4" aria-hidden />
            </Link>
            <Logo />
            <span className="hidden h-4 w-px bg-border sm:inline-block" aria-hidden />
            <span className="hidden text-xs font-medium text-muted-foreground sm:inline-block">New project</span>
          </div>
          <Link href="/workspace" className="text-xs font-medium text-muted-foreground hover:text-foreground">
            Cancel
          </Link>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-8 px-5 py-8 sm:px-8 lg:grid-cols-[220px_minmax(0,1fr)_280px] lg:items-start">
        <nav aria-label="Onboarding steps" className="hidden lg:block">
          <p className="font-mono text-[10px] font-medium uppercase tracking-[.18em] text-primary">Set up your project</p>
          <ol className="mt-4 space-y-1">
            {STEPS.map((s, i) => {
              const active = i === step;
              const done = i < step;
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => i <= step && setStep(i)}
                    disabled={i > step}
                    className={`flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${active ? "bg-secondary" : "hover:bg-muted"} disabled:opacity-60`}
                  >
                    <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[10px] font-semibold ${done ? "border-primary bg-primary text-primary-foreground" : active ? "border-primary text-primary" : "border-border text-muted-foreground"}`}>
                      {done ? <Check className="h-3 w-3" aria-hidden /> : i + 1}
                    </span>
                    <span>
                      <span className={`block text-sm font-medium ${active ? "text-foreground" : "text-muted-foreground"}`}>{s.label}</span>
                      <span className="block text-[11px] text-muted-foreground">{s.hint}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="mt-6 rounded-lg border border-border bg-card p-3 text-[11px] leading-5 text-muted-foreground">
            <ShieldCheck className="mb-1 h-4 w-4 text-primary" aria-hidden />
            No learner code is executed on the server. Your project is a plan, files, and a tutor conversation.
          </div>
        </nav>

        <section className="surface-shadow rounded-2xl border border-card-border/90 bg-card p-5 sm:p-7" aria-live="polite">
          {step === 0 && (
            <div>
              <div className="flex items-center gap-2">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-secondary text-secondary-foreground">
                  <Receipt className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[.18em] text-primary">Step 1 of 3</p>
                  <h1 className="font-display text-xl font-bold">What do you want to build?</h1>
                </div>
              </div>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                A sentence is enough. Sparky turns it into milestones, tasks, and the concepts behind each step.
              </p>
              {isGuided && (
                <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden /> Guided expense tracker
                </div>
              )}
              <label htmlFor="onboarding-idea" className="mt-4 block text-xs font-medium text-muted-foreground">
                Your idea
              </label>
              <textarea
                id="onboarding-idea"
                rows={6}
                maxLength={2000}
                value={idea}
                onChange={(e) => {
                  setIdea(e.target.value);
                  setIdeaTouched(true);
                }}
                placeholder="A habit tracker that shows my streak and celebrates small wins..."
                className="mt-1 w-full resize-none rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                <span>{idea.trim().length} / 2000</span>
                {ideaTouched && startedFromSample && <span>Editing turns this into a custom AI plan.</span>}
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <div className="flex items-center gap-2">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-secondary text-secondary-foreground">
                  <Code2 className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[.18em] text-primary">Step 2 of 3</p>
                  <h1 className="font-display text-xl font-bold">Choose your stack</h1>
                </div>
              </div>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                Sparky uses this for starter files, syntax help, and the depth of each explanation.
              </p>

              <label htmlFor="onboarding-language" className="mt-5 block text-xs font-medium text-muted-foreground">Language</label>
              <select
                id="onboarding-language"
                value={language}
                onChange={(e) => setLanguage(e.target.value as ProjectInputLanguage)}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2.5 text-sm text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {Object.values(ProjectInputLanguage).map((l) => <option key={l} value={l}>{l}</option>)}
              </select>

              <p className="mt-5 text-xs font-medium text-muted-foreground">Your level</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {LEVELS.map((l) => {
                  const active = level === l.id;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setLevel(l.id)}
                      className={`rounded-lg border p-3 text-left transition-colors ${active ? "border-primary bg-primary/5" : "border-border hover:bg-muted"}`}
                    >
                      <span className="flex items-center justify-between text-sm font-semibold">
                        {l.label}
                        {active && <CheckCircle2 className="h-4 w-4 text-primary" aria-hidden />}
                      </span>
                      <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{l.blurb}</span>
                    </button>
                  );
                })}
              </div>

              {workspaces.data && workspaces.data.length > 1 && (
                <>
                  <label htmlFor="onboarding-workspace" className="mt-5 block text-xs font-medium text-muted-foreground">Workspace</label>
                  <select
                    id="onboarding-workspace"
                    value={workspaceId}
                    onChange={(e) => setWorkspaceId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2.5 text-sm text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="">Personal workspace</option>
                    {workspaces.data.map((w) => <option key={w.id} value={w.id}>{w.name}{w.kind === "team" ? " (team)" : ""}</option>)}
                  </select>
                </>
              )}
            </div>
          )}

          {step === 2 && (
            <div>
              <div className="flex items-center gap-2">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-secondary text-secondary-foreground">
                  <Bot className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[.18em] text-primary">Step 3 of 3</p>
                  <h1 className="font-display text-xl font-bold">Pick your AI tutor</h1>
                </div>
              </div>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                Your choice is saved with the project. Sparky uses its managed provider keys, so you can switch later without pasting a key.
              </p>

              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {AI_PROVIDERS.map((p) => {
                  const active = provider === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => chooseProvider(p.id)}
                      className={`rounded-lg border p-3 text-left transition-colors ${active ? "border-primary bg-primary/5" : "border-border hover:bg-muted"}`}
                    >
                      <span className="flex items-center justify-between text-sm font-semibold">
                        {p.name}
                        {active ? <CheckCircle2 className="h-4 w-4 text-primary" aria-hidden /> : <KeyRound className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">{p.tagline}</span>
                    </button>
                  );
                })}
              </div>

              {providerOption && (
                <div className="mt-4">
                  <p className="text-xs font-medium text-muted-foreground">{providerOption.name} models</p>
                  <div className="mt-2 space-y-2">
                    {providerOption.models.map((m) => {
                      const active = model === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setModel(m.id)}
                          className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${active ? "border-primary bg-primary/5" : "border-border hover:bg-muted"}`}
                        >
                          <span className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border ${active ? "border-primary" : "border-border"}`}>
                            {active && <span className="h-2 w-2 rounded-full bg-primary" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                              {m.name}
                              {m.recommended && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">Recommended</span>}
                            </span>
                            {m.note && <span className="block text-[11px] text-muted-foreground">{m.note}</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {error && (
            <p role="alert" className="mt-4 flex items-start gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {error}
            </p>
          )}

          <div className="mt-6 flex items-center justify-between gap-3 border-t border-border pt-4">
            <button
              type="button"
              onClick={back}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-3.5 py-2 text-sm font-medium hover:bg-muted"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden /> Back
            </button>
            {step < STEPS.length - 1 ? (
              <button
                type="button"
                onClick={next}
                disabled={!canContinue}
                className="focus-ring inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                Continue <ArrowRight className="h-4 w-4" aria-hidden />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void submit()}
                disabled={create.isPending || !model}
                className="focus-ring inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {create.isPending ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Creating...</> : <><Sparkles className="h-4 w-4" aria-hidden /> Create project</>}
              </button>
            )}
          </div>
        </section>

        <aside className="space-y-4 lg:sticky lg:top-6">
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Project summary</p>
            <dl className="mt-3 space-y-2.5 text-xs">
              <div>
                <dt className="text-muted-foreground">Plan</dt>
                <dd className="mt-0.5 line-clamp-3 font-medium">{idea.trim() || "Describe an idea first"}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Language</dt>
                <dd className="font-mono">{language}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Level</dt>
                <dd className="capitalize">{level}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Source</dt>
                <dd className="inline-flex items-center gap-1">
                  <FolderGit2 className="h-3.5 w-3.5 text-secondary-foreground" aria-hidden />
                  {isGuided ? "Guided" : "AI plan"}
                </dd>
              </div>
              <div className="border-t border-border pt-2.5">
                <dt className="text-muted-foreground">Tutor</dt>
                <dd className="mt-0.5 font-medium">{selectedModel?.name ?? "Choose a model"}</dd>
                <dd className="text-[11px] text-muted-foreground">{providerOption?.name ?? ""}</dd>
              </div>
            </dl>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 text-[11px] leading-5 text-muted-foreground">
            <p className="flex items-center gap-1.5 font-semibold text-foreground"><ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden /> Guardrails stay on</p>
            <p className="mt-1.5">Solution requests unlock after a real attempt. Hints are always free to ask.</p>
          </div>
        </aside>
      </main>
    </div>
  );
}
