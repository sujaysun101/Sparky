import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListProjects,
  getListProjectsQueryKey,
  useCreateProject,
  useListWorkspaces,
  getListWorkspacesQueryKey,
  ProjectInputLanguage,
  ProjectInputLevel,
} from "@workspace/api-client-react";
import { UserButton, useUser } from "@clerk/react";
import {
  ArrowRight,
  Sparkles,
  Receipt,
  AlertTriangle,
  RotateCw,
  FolderOpen,
  Loader2,
  Clock3,
  Plus,
  Megaphone,
  Code2,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ProjectWorkspaceMove, WorkspaceControls } from "@/components/workspace-controls";
import { SettingsControls } from "@/components/settings-modal";
import { Logo } from "@/pages/home";
import { errMsg } from "@/lib/sparky";

const SAMPLE_IDEA =
  "An expense tracker where I can add expenses with an amount, category and date, see a running total, and filter by category.";

interface SiteStatus {
  maintenanceMode: boolean;
  aiEnabled: boolean;
  guestAccessEnabled: boolean;
  announcementBanner: string | null;
}

export default function WorkspaceDashboard() {
  const { user } = useUser();
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  const projects = useListProjects();
  const workspaceQuery = useListWorkspaces({
    query: { enabled: true, queryKey: getListWorkspacesQueryKey() },
  });
  const create = useCreateProject();

  const [idea, setIdea] = useState("");
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState("");
  const [language, setLanguage] = useState<ProjectInputLanguage>("JavaScript");
  const [level, setLevel] = useState<ProjectInputLevel>("beginner");
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingKind, setPendingKind] = useState<"sample" | "custom" | null>(null);
  const [siteStatus, setSiteStatus] = useState<SiteStatus | null>(null);

  useEffect(() => {
    fetch("/api/site-status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setSiteStatus(d);
      })
      .catch(() => {});
  }, []);

  async function submit(sample: boolean) {
    setFormError(null);
    const text = sample ? SAMPLE_IDEA : idea.trim();
    if (!sample && text.length < 5) {
      setFormError("Describe your idea in at least a few words.");
      return;
    }
    setPendingKind(sample ? "sample" : "custom");
    try {
      const ws = await create.mutateAsync({
        data: {
          idea: text,
          language,
          level,
          sample,
          ...(selectedWorkspaceId ? { workspaceId: selectedWorkspaceId } : {}),
        },
      });
      qc.invalidateQueries({ queryKey: getListProjectsQueryKey() });
      setLocation(`/projects/${ws.project.id}`);
    } catch (e) {
      setFormError(errMsg(e));
    } finally {
      setPendingKind(null);
    }
  }

  const fieldCls =
    "w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  const filteredProjects = (projects.data ?? []).filter((p) => {
    if (!selectedWorkspaceId) return true;
    return p.workspaceId === selectedWorkspaceId;
  });

  const latestProject = projects.data?.[0];
  const displayName = user?.firstName || user?.username || "there";

  return (
    <div className="min-h-[100dvh] bg-background">
      {siteStatus?.maintenanceMode && (
        <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-center text-xs font-medium text-amber-700 dark:text-amber-300">
          Sparky is currently in maintenance mode. Viewing projects is available, while edits and new runs are temporarily paused.
        </div>
      )}
      {!siteStatus?.maintenanceMode && siteStatus?.announcementBanner && (
        <div className="border-b border-primary/20 bg-primary/10 px-4 py-2 text-center text-xs font-medium text-foreground flex items-center justify-center gap-2">
          <Megaphone className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden />
          <span>{siteStatus.announcementBanner}</span>
        </div>
      )}

      <header className="sticky top-0 z-20 border-b border-border/80 bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-5 py-3.5 sm:px-8">
          <div className="flex items-center gap-3">
            <Link href="/workspace" className="focus-ring rounded-md">
              <Logo />
            </Link>
            <span className="hidden h-4 w-px bg-border sm:inline-block" aria-hidden />
            <span className="hidden text-xs font-medium text-muted-foreground sm:inline-block">
              Workspace
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <Link href="/pricing" className="hidden rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted sm:inline" data-testid="link-pricing">Plans</Link>
            <Link href="/account" className="hidden rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted sm:inline" data-testid="link-account">Usage</Link>
            <SettingsControls />
            <UserButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8">
        <div className="flex flex-col justify-between gap-4 border-b border-border/70 pb-6 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono text-[10px] font-medium uppercase tracking-[.18em] text-primary">
              Your Workspace
            </p>
            <h1 className="font-display mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
              Welcome back, {displayName}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Open a project to pick up where you left off, or start a new one.
            </p>
          </div>
          {latestProject && (
            <Link
              href={`/projects/${latestProject.id}`}
              className="focus-ring inline-flex items-center gap-2 self-start rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 sm:self-auto"
            >
              <Code2 className="h-4 w-4" aria-hidden />
              Continue: {latestProject.title}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          )}
        </div>

        <div className="mt-7 grid gap-8 lg:grid-cols-[1.25fr_.75fr] lg:items-start">
          {/* Left / Primary column: Workspaces & Projects */}
          <section aria-labelledby="workspace-projects-heading" className="min-w-0">
            <div className="mb-5 rounded-xl border border-border/80 bg-card p-4">
              <WorkspaceControls
                workspaces={workspaceQuery.data ?? []}
                selectedWorkspaceId={selectedWorkspaceId}
                onSelect={setSelectedWorkspaceId}
                loading={workspaceQuery.isLoading}
              />
              {workspaceQuery.isError && (
                <div
                  role="alert"
                  data-testid="text-workspaces-error"
                  className="mt-3 flex items-center justify-between rounded-lg bg-destructive/5 px-3 py-2 text-xs text-destructive"
                >
                  <span>Couldn’t load your workspaces.</span>
                  <button
                    type="button"
                    data-testid="button-retry-workspaces"
                    onClick={() => workspaceQuery.refetch()}
                    className="inline-flex items-center gap-1 font-semibold"
                  >
                    <RotateCw className="h-3.5 w-3.5" aria-hidden /> Retry
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-4">
              <h2 id="workspace-projects-heading" className="font-display text-lg font-bold">
                Your Projects
              </h2>
              <span className="text-xs text-muted-foreground">
                {filteredProjects.length} {filteredProjects.length === 1 ? "project" : "projects"}
              </span>
            </div>

            <div className="mt-4">
              {projects.isLoading ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  {[0, 1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-36 rounded-xl" />
                  ))}
                </div>
              ) : projects.isError ? (
                <div
                  role="alert"
                  data-testid="text-projects-error"
                  className="flex items-center justify-between rounded-xl border border-destructive/30 bg-card p-4 text-sm"
                >
                  <span className="text-destructive">
                    Couldn&apos;t load projects: {errMsg(projects.error)}
                  </span>
                  <button
                    data-testid="button-retry-projects"
                    onClick={() => projects.refetch()}
                    className="inline-flex items-center gap-1 font-medium"
                  >
                    <RotateCw className="h-4 w-4" aria-hidden /> Retry
                  </button>
                </div>
              ) : !filteredProjects.length ? (
                <div
                  className="flex flex-col items-start gap-4 rounded-2xl border border-dashed border-border bg-card/60 p-6 sm:flex-row sm:items-center sm:p-8"
                  data-testid="empty-projects"
                >
                  <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-secondary text-secondary-foreground">
                    <FolderOpen className="h-6 w-6" aria-hidden />
                  </div>
                  <div>
                    <p className="font-display text-base font-semibold text-foreground">
                      No projects in this workspace yet.
                    </p>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">
                      Use the New Project panel on the right to start from a custom idea or try the guided expense tracker.
                    </p>
                  </div>
                </div>
              ) : (
                <ul className="grid gap-4 sm:grid-cols-2">
                  {filteredProjects.map((p) => {
                    const pct = p.totalTasks ? Math.round((p.completedTasks / p.totalTasks) * 100) : 0;
                    return (
                      <li
                        key={p.id}
                        className="group flex flex-col justify-between rounded-xl border border-border/90 bg-card p-5 transition-colors hover:border-primary/40"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <Link
                              href={`/projects/${p.id}`}
                              data-testid={`link-project-${p.id}`}
                              className="focus-ring font-display text-base font-bold text-foreground group-hover:text-primary"
                            >
                              {p.title}
                            </Link>
                            <span className="shrink-0 rounded-md bg-secondary px-2 py-0.5 font-mono text-[11px] font-medium text-secondary-foreground">
                              {p.language}
                            </span>
                          </div>
                          <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-muted-foreground">
                            {p.idea}
                          </p>
                        </div>

                        <div className="mt-4 space-y-3">
                          <div>
                            <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                              <span>
                                {p.completedTasks} / {p.totalTasks} tasks
                              </span>
                              <span className="font-mono">{pct}%</span>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
                              <div
                                className="h-full rounded-full bg-primary transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-3">
                            <ProjectWorkspaceMove
                              project={p}
                              workspaces={workspaceQuery.data ?? []}
                            />
                            <Link
                              href={`/projects/${p.id}`}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                            >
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

          {/* Right column: New Project Creator */}
          <section
            id="start-project"
            className="surface-shadow rounded-2xl border border-card-border/90 bg-card p-5 sm:p-6"
            aria-labelledby="project-form-title"
          >
            <div className="flex items-center gap-2">
              <Plus className="h-4 w-4 text-primary" aria-hidden />
              <h2 id="project-form-title" className="font-display text-lg font-bold">
                New project
              </h2>
            </div>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Saved directly to your selected workspace.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="language" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Language
                </label>
                <select
                  id="language"
                  data-testid="select-language"
                  className={fieldCls}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as ProjectInputLanguage)}
                >
                  {Object.values(ProjectInputLanguage).map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="level" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Level
                </label>
                <select
                  id="level"
                  data-testid="select-level"
                  className={fieldCls}
                  value={level}
                  onChange={(e) => setLevel(e.target.value as ProjectInputLevel)}
                >
                  {Object.values(ProjectInputLevel).map((l) => (
                    <option key={l} value={l}>
                      {l[0].toUpperCase() + l.slice(1)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="button"
              data-testid="button-sample"
              onClick={() => void submit(true)}
              disabled={create.isPending || siteStatus?.maintenanceMode}
              className="group mt-4 flex w-full items-center gap-3 rounded-xl border border-border bg-secondary/70 p-3.5 text-left transition-colors hover:bg-secondary disabled:opacity-60"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-card text-secondary-foreground">
                <Receipt className="h-4 w-4" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground">
                  Try the expense tracker
                </span>
                <span className="block text-xs text-muted-foreground">
                  Guided starter project
                </span>
              </span>
              {pendingKind === "sample" ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-label="Creating" />
              ) : (
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden />
              )}
            </button>

            <div className="my-4 flex items-center gap-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              or custom idea
              <span className="h-px flex-1 bg-border" />
            </div>

            <label htmlFor="idea" className="mb-1 block text-xs font-medium text-muted-foreground">
              What do you want to build?
            </label>
            <textarea
              id="idea"
              data-testid="input-idea"
              rows={4}
              maxLength={2000}
              value={idea}
              onChange={(e) => setIdea(e.target.value)}
              placeholder="A habit tracker that shows my streak and celebrates small wins..."
              className={fieldCls + " resize-none rounded-lg"}
            />

            <button
              type="button"
              data-testid="button-create"
              onClick={() => void submit(false)}
              disabled={create.isPending || siteStatus?.maintenanceMode || siteStatus?.aiEnabled === false}
              className="focus-ring mt-3 inline-flex w-full items-center justify-center gap-2 rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {pendingKind === "custom" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Planning with AI…
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" aria-hidden /> Plan it with AI
                </>
              )}
            </button>

            <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Clock3 className="h-3.5 w-3.5" aria-hidden /> Custom plans are generated live with Gemini.
            </p>

            {formError && (
              <p
                role="alert"
                data-testid="text-create-error"
                className="mt-3 flex items-start gap-2 rounded-md bg-destructive/10 p-3 text-xs text-destructive"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {formError}
              </p>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
