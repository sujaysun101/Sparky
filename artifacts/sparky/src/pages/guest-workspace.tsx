import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  useCreateProject,
  useGetAccount,
  useListProjects,
  getListProjectsQueryKey,
  ProjectInputLanguage,
  ProjectInputLevel,
} from "@workspace/api-client-react";
import { AlertTriangle, ArrowRight, Coins, FolderOpen, Loader2, Plus, Receipt, Sparkles } from "lucide-react";
import { SettingsControls } from "@/components/settings-modal";
import { Logo } from "@/pages/home";
import { errMsg } from "@/lib/sparky";

const SAMPLE_IDEA =
  "An expense tracker where I can add expenses with an amount, category and date, see a running total, and filter by category.";

// The guest workspace. It is the destination for "Try a project as a guest" in
// the local preview, so the button opens a real workspace instead of silently
// minting another sample project on every click.
export default function GuestWorkspacePage() {
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  const projects = useListProjects();
  const account = useGetAccount();
  const create = useCreateProject();

  const [idea, setIdea] = useState("");
  const [language, setLanguage] = useState<ProjectInputLanguage>("JavaScript");
  const [level, setLevel] = useState<ProjectInputLevel>("beginner");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"sample" | "custom" | null>(null);

  async function submit(sample: boolean) {
    setError(null);
    const text = sample ? SAMPLE_IDEA : idea.trim();
    if (!sample && text.length < 5) {
      setError("Describe your idea in at least a few words.");
      return;
    }
    setPending(sample ? "sample" : "custom");
    try {
      const created = await create.mutateAsync({ data: { idea: text, language, level, sample } });
      qc.invalidateQueries({ queryKey: getListProjectsQueryKey() });
      setLocation(`/projects/${created.project.id}`);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setPending(null);
    }
  }

  const credits = account.data?.credits;
  const list = projects.data ?? [];

  return (
    <div className="min-h-[100dvh] bg-background">
      <header className="sticky top-0 z-20 border-b border-border/80 bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-5 py-3.5 sm:px-8">
          <div className="flex items-center gap-3">
            <Link href="/" className="focus-ring rounded-md"><Logo /></Link>
            <span className="hidden h-4 w-px bg-border sm:inline-block" aria-hidden />
            <span className="hidden text-xs font-medium text-muted-foreground sm:inline-block">Workspace</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Link href="/pricing" className="hidden rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted sm:inline">Plans</Link>
            <Link href="/account" className="hidden rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted sm:inline">Usage</Link>
            <SettingsControls />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8">
        <div className="flex flex-col justify-between gap-4 border-b border-border/70 pb-6 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono text-[10px] font-medium uppercase tracking-[.18em] text-primary">Your Workspace</p>
            <h1 className="font-display mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Guest workspace</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Projects stay in this browser until you sign in and move them to an account.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {credits && (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-muted-foreground">
                <Coins className="h-3.5 w-3.5" aria-hidden />
                {credits.unlimited ? "Unlimited credits" : `${credits.available} credits left today`}
              </span>
            )}
            <button
              type="button"
              onClick={() => void submit(true)}
              disabled={create.isPending}
              className="focus-ring inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {pending === "sample" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
              New sample project
            </button>
          </div>
        </div>

        <div className="mt-7 grid gap-8 lg:grid-cols-[1.25fr_.75fr] lg:items-start">
          <section aria-labelledby="guest-projects-heading" className="min-w-0">
            <div className="flex items-center justify-between gap-4">
              <h2 id="guest-projects-heading" className="font-display text-lg font-bold">Your projects</h2>
              <span className="text-xs text-muted-foreground">
                {list.length} {list.length === 1 ? "project" : "projects"}
              </span>
            </div>

            <div className="mt-4">
              {projects.isLoading ? (
                <p className="text-sm text-muted-foreground">Loading projects…</p>
              ) : projects.isError ? (
                <p role="alert" className="rounded-xl border border-destructive/30 bg-card p-4 text-sm text-destructive">
                  Could not load projects: {errMsg(projects.error)}
                </p>
              ) : list.length === 0 ? (
                <div className="flex flex-col items-start gap-4 rounded-2xl border border-dashed border-border bg-card/60 p-6 sm:flex-row sm:items-center">
                  <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-secondary text-secondary-foreground">
                    <FolderOpen className="h-6 w-6" aria-hidden />
                  </div>
                  <div>
                    <p className="font-display text-base font-semibold">No projects yet.</p>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">
                      Start with the guided expense tracker, or describe your own idea on the right.
                    </p>
                  </div>
                </div>
              ) : (
                <ul className="grid gap-4 sm:grid-cols-2">
                  {list.map((p) => {
                    const pct = p.totalTasks ? Math.round((p.completedTasks / p.totalTasks) * 100) : 0;
                    return (
                      <li key={p.id} className="group flex flex-col justify-between rounded-xl border border-border/90 bg-card p-5 transition-colors hover:border-primary/40">
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <Link href={`/projects/${p.id}`} className="focus-ring font-display text-base font-bold group-hover:text-primary">
                              {p.title}
                            </Link>
                            <span className="shrink-0 rounded-md bg-secondary px-2 py-0.5 font-mono text-[11px] font-medium text-secondary-foreground">
                              {p.language}
                            </span>
                          </div>
                          <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-muted-foreground">{p.idea}</p>
                        </div>
                        <div className="mt-4 space-y-3">
                          <div>
                            <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                              <span>{p.completedTasks} / {p.totalTasks} tasks</span>
                              <span className="font-mono">{pct}%</span>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
                              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                          <div className="flex items-center justify-end border-t border-border/60 pt-3">
                            <Link href={`/projects/${p.id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                              Open <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                            </Link>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          <section id="start-project" className="surface-shadow rounded-2xl border border-card-border/90 bg-card p-5 sm:p-6" aria-labelledby="guest-form-title">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" aria-hidden />
              <h2 id="guest-form-title" className="font-display text-lg font-bold">Start a project</h2>
            </div>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">Saved to this guest session.</p>

            <button
              type="button"
              onClick={() => void submit(true)}
              disabled={create.isPending}
              className="group mt-4 flex w-full items-center gap-3 rounded-xl border border-border bg-secondary/70 p-3.5 text-left transition-colors hover:bg-secondary disabled:opacity-60"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-card text-secondary-foreground">
                <Receipt className="h-4 w-4" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Try the expense tracker</span>
                <span className="block text-xs text-muted-foreground">Guided starter project</span>
              </span>
              {pending === "sample" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden />}
            </button>

            <div className="my-4 flex items-center gap-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              <span className="h-px flex-1 bg-border" /> or custom idea <span className="h-px flex-1 bg-border" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-medium text-muted-foreground">
                Language
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as ProjectInputLanguage)}
                  className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                >
                  {Object.values(ProjectInputLanguage).map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
              </label>
              <label className="block text-xs font-medium text-muted-foreground">
                Level
                <select
                  value={level}
                  onChange={(e) => setLevel(e.target.value as ProjectInputLevel)}
                  className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                >
                  {Object.values(ProjectInputLevel).map((l) => <option key={l} value={l}>{l[0].toUpperCase() + l.slice(1)}</option>)}
                </select>
              </label>
            </div>

            <label htmlFor="guest-idea" className="mt-3 block text-xs font-medium text-muted-foreground">What do you want to build?</label>
            <textarea
              id="guest-idea"
              rows={4}
              maxLength={2000}
              value={idea}
              onChange={(e) => setIdea(e.target.value)}
              placeholder="A habit tracker that shows my streak and celebrates small wins..."
              className="mt-1 w-full resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
            />

            <button
              type="button"
              onClick={() => void submit(false)}
              disabled={create.isPending}
              className="focus-ring mt-3 inline-flex w-full items-center justify-center gap-2 rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {pending === "custom" ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Planning with AI…</> : <><Sparkles className="h-4 w-4" aria-hidden /> Plan it with AI</>}
            </button>

            {error && (
              <p role="alert" className="mt-3 flex items-start gap-2 rounded-md bg-destructive/10 p-3 text-xs text-destructive">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {error}
              </p>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
