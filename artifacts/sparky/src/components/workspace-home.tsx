import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import {
  getListWorkspacesQueryKey,
  useGetAccount,
  useListProjects,
  useListWorkspaces,
} from "@workspace/api-client-react";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  Clock3,
  Coins,
  CreditCard,
  FolderGit2,
  FolderKanban,
  FolderOpen,
  Gauge,
  LayoutDashboard,
  Megaphone,
  Plus,
  RotateCw,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { ProjectWorkspaceMove } from "@/components/workspace-controls";
import { SettingsControls } from "@/components/settings-modal";
import { Logo } from "@/pages/home";
import { errMsg } from "@/lib/sparky";
import { modelLabel } from "@/lib/ai-models";

type Mode = "account" | "guest";

interface WorkspaceHomeProps {
  mode: Mode;
  displayName?: string;
  userSlot?: ReactNode;
}

type Filter = "all" | "active" | "done";

interface SiteStatus {
  maintenanceMode: boolean;
  aiEnabled: boolean;
  guestAccessEnabled: boolean;
  announcementBanner: string | null;
}

export default function WorkspaceHome({ mode, displayName, userSlot }: WorkspaceHomeProps) {
  const [, setLocation] = useLocation();
  const projects = useListProjects();
  const account = useGetAccount();
  const workspaces = useListWorkspaces({ query: { queryKey: getListWorkspacesQueryKey() } });

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [siteStatus, setSiteStatus] = useState<SiteStatus | null>(null);

  useEffect(() => {
    fetch("/api/site-status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setSiteStatus(d);
      })
      .catch(() => {});
  }, []);

  const list = projects.data ?? [];
  const stats = useMemo(() => {
    const completed = list.reduce((sum, p) => sum + p.completedTasks, 0);
    const total = list.reduce((sum, p) => sum + p.totalTasks, 0);
    return { completed, total };
  }, [list]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.filter((p) => {
      if (q && !`${p.title} ${p.idea} ${p.language}`.toLowerCase().includes(q)) return false;
      const done = p.totalTasks > 0 && p.completedTasks >= p.totalTasks;
      if (filter === "active") return !done;
      if (filter === "done") return done;
      return true;
    });
  }, [list, query, filter]);

  const latest = list[0];
  const credits = account.data?.credits;
  const plan = account.data?.plan;
  const isAdmin = account.data?.account.role === "admin";
  const isGuest = mode === "guest" || account.data?.guest === true;
  const greeting = displayName ? `Welcome back, ${displayName}` : "Welcome to your workspace";
  const projectLimit = plan?.maxProjectsPerWorkspace ?? 10;

  function scrollToProjects() {
    document.getElementById("projects")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="min-h-[100dvh] bg-background">
      {siteStatus?.maintenanceMode && (
        <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-center text-xs font-medium text-amber-700 dark:text-amber-300">
          Sparky is in maintenance mode. Viewing projects is available, while edits and new runs are paused.
        </div>
      )}
      {!siteStatus?.maintenanceMode && siteStatus?.announcementBanner && (
        <div className="flex items-center justify-center gap-2 border-b border-primary/20 bg-primary/10 px-4 py-2 text-center text-xs font-medium text-foreground">
          <Megaphone className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
          <span>{siteStatus.announcementBanner}</span>
        </div>
      )}
      <div className="mx-auto flex min-h-[100dvh] max-w-[1600px]">
        <aside className="sticky top-0 hidden h-[100dvh] w-60 shrink-0 flex-col border-r border-border/80 bg-card/60 px-3 py-4 lg:flex">
          <Link href="/workspace" className="px-2"><Logo /></Link>
          <p className="mt-6 px-2 font-mono text-[10px] font-medium uppercase tracking-[.18em] text-muted-foreground">Workspace</p>
          <nav aria-label="Workspace" className="mt-2 space-y-1">
            <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="flex w-full items-center gap-2.5 rounded-md bg-secondary px-2.5 py-2 text-sm font-medium text-secondary-foreground">
              <LayoutDashboard className="h-4 w-4" aria-hidden /> Overview
            </button>
            <button type="button" onClick={scrollToProjects} className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
              <FolderKanban className="h-4 w-4" aria-hidden /> Projects
              <span className="ml-auto rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">{list.length}</span>
            </button>
            <Link href="/pricing" className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
              <CreditCard className="h-4 w-4" aria-hidden /> Plans
            </Link>
            <Link href="/account" className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
              <Gauge className="h-4 w-4" aria-hidden /> Usage
            </Link>
            {isAdmin && (
              <Link href="/admin" className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
                <Users className="h-4 w-4" aria-hidden /> Admin
              </Link>
            )}
          </nav>

          <div className="mt-auto space-y-3">
            <div className="rounded-xl border border-border bg-background/70 p-3">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                <Coins className="h-3.5 w-3.5 text-primary" aria-hidden /> {plan?.name ?? "Free"} plan
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {credits?.unlimited ? "Unlimited demo credits" : `${credits?.available ?? 0} credits left today`}
              </p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${credits?.unlimited ? 100 : Math.min(100, ((credits?.available ?? 0) / Math.max(1, credits?.dailyCap ?? 1)) * 100)}%` }}
                />
              </div>
              <Link href="/pricing" className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline">
                Compare plans <ArrowRight className="h-3 w-3" aria-hidden />
              </Link>
            </div>
            {isGuest && (
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-[11px] leading-5 text-muted-foreground">
                <ShieldCheck className="mb-1 h-3.5 w-3.5 text-primary" aria-hidden />
                Guest projects live in this browser. Create an account to keep them across devices.
              </div>
            )}
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 border-b border-border/80 bg-background/90 backdrop-blur">
            <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <span className="lg:hidden"><Logo /></span>
                <div className="hidden min-w-0 lg:block">
                  <p className="truncate text-sm font-semibold">{mode === "guest" ? "Guest workspace" : "Your workspace"}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{plan?.name ?? "Free"} plan · {stats.total} steps planned</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative hidden sm:block">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search projects"
                    aria-label="Search projects"
                    className="w-44 rounded-md border border-input bg-card py-1.5 pl-8 pr-3 text-xs text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring md:w-60"
                  />
                </div>
                <Link href="/pricing" className="hidden rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted sm:inline">Plans</Link>
                <Link href="/account" className="hidden rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted sm:inline">Usage</Link>
                <SettingsControls compact />
                {userSlot ?? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-muted-foreground">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden /> Guest
                  </span>
                )}
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
            {isGuest && (
              <div className="mb-5 flex flex-col gap-2 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                <p className="flex items-center gap-2 text-muted-foreground">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                  You are in a guest session. Projects stay in this browser until you sign in.
                </p>
                <Link href="/sign-up" className="font-semibold text-primary hover:underline">Create an account</Link>
              </div>
            )}

            <div className="flex flex-col justify-between gap-4 border-b border-border/70 pb-6 sm:flex-row sm:items-end">
              <div>
                <p className="font-mono text-[10px] font-medium uppercase tracking-[.18em] text-primary">Overview</p>
                <h1 className="font-display mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{greeting}</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  Pick up a project, start a new one, or check how your tutor budget is doing.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                <Link href="/onboarding?sample=1" className="focus-ring inline-flex items-center gap-2 rounded-md border border-border bg-card px-3.5 py-2 text-sm font-medium hover:bg-muted">
                  <Sparkles className="h-4 w-4 text-primary" aria-hidden /> Guided project
                </Link>
                <Link href="/onboarding" className="focus-ring inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90">
                  <Plus className="h-4 w-4" aria-hidden /> New project
                </Link>
              </div>
            </div>

            <section aria-label="Workspace stats" className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Stat icon={<FolderKanban className="h-4 w-4" />} label="Projects" value={String(list.length)} hint={`${Math.max(0, projectLimit - list.length)} slots left on ${plan?.name ?? "Free"}`} />
              <Stat icon={<CheckCircle2 className="h-4 w-4" />} label="Steps completed" value={`${stats.completed}`} hint={`of ${stats.total} planned steps`} />
              <Stat icon={<Coins className="h-4 w-4" />} label="Credits left today" value={credits?.unlimited ? "Unlimited" : String(credits?.available ?? 0)} hint={credits?.unlimited ? "Demo account, never depletes" : `${credits?.spent ?? 0} spent today`} />
              <Stat icon={<Gauge className="h-4 w-4" />} label="Tutor runs (30d)" value={String(account.data?.runs30d ?? 0)} hint={`${account.data?.generations30d ?? 0} solution or generate`} />
            </section>

            <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px] xl:items-start">
              <div className="min-w-0 space-y-6">
                {latest && (
                  <section className="surface-shadow overflow-hidden rounded-2xl border border-card-border/90 bg-card" aria-labelledby="continue-heading">
                    <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p id="continue-heading" className="font-mono text-[10px] uppercase tracking-[.18em] text-primary">Continue where you left off</p>
                        <h2 className="font-display mt-1 truncate text-xl font-bold">{latest.title}</h2>
                        <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{latest.idea}</p>
                        <div className="mt-3 flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                          <span className="rounded bg-secondary px-2 py-0.5 text-secondary-foreground">{latest.language}</span>
                          <span>{latest.level}</span>
                          <span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" aria-hidden /> {latest.completedTasks}/{latest.totalTasks} steps</span>
                          {latest.aiModel && <span className="inline-flex items-center gap-1 normal-case"><Sparkles className="h-3 w-3 text-primary" aria-hidden /> {modelLabel(latest.aiProvider, latest.aiModel)}</span>}
                        </div>
                      </div>
                      <Link href={`/projects/${latest.id}`} className="inline-flex shrink-0 items-center gap-2 self-start rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 sm:self-auto">
                        Open project <ArrowRight className="h-4 w-4" aria-hidden />
                      </Link>
                    </div>
                    <div className="h-1.5 w-full bg-secondary">
                      <div
                        className="h-full bg-primary transition-all"
                        style={{ width: `${latest.totalTasks ? Math.round((latest.completedTasks / latest.totalTasks) * 100) : 0}%` }}
                      />
                    </div>
                  </section>
                )}

                <section id="projects" aria-labelledby="projects-heading">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 id="projects-heading" className="font-display text-lg font-bold">Your projects</h2>
                      <p className="text-xs text-muted-foreground">{filtered.length} of {list.length} shown</p>
                    </div>
                    <div className="flex items-center gap-1 rounded-lg border border-border bg-card p-1">
                      {(["all", "active", "done"] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setFilter(f)}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${filter === f ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                        >
                          {f === "active" ? "In progress" : f}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="mt-4">
                    {projects.isLoading ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        {[0, 1, 2, 3].map((i) => <div key={i} className="h-40 animate-pulse rounded-xl border border-border bg-card" />)}
                      </div>
                    ) : projects.isError ? (
                      <div role="alert" className="flex items-center justify-between rounded-xl border border-destructive/30 bg-card p-4 text-sm">
                        <span className="text-destructive">Could not load projects: {errMsg(projects.error)}</span>
                        <button onClick={() => projects.refetch()} className="inline-flex items-center gap-1 font-medium"><RotateCw className="h-4 w-4" aria-hidden /> Retry</button>
                      </div>
                    ) : list.length === 0 ? (
                      <div className="flex flex-col items-start gap-4 rounded-2xl border border-dashed border-border bg-card/60 p-6 sm:flex-row sm:items-center">
                        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-secondary text-secondary-foreground"><FolderOpen className="h-6 w-6" aria-hidden /></div>
                        <div>
                          <p className="font-display text-base font-semibold">No projects yet.</p>
                          <p className="mt-1 text-sm leading-6 text-muted-foreground">Start with the guided expense tracker, or describe your own idea. Onboarding takes about a minute.</p>
                          <Link href="/onboarding?sample=1" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">Start a project <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>
                        </div>
                      </div>
                    ) : filtered.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-border bg-card/60 p-6 text-sm text-muted-foreground">
                        No projects match this search or filter.
                      </div>
                    ) : (
                      <ul className="grid gap-3 sm:grid-cols-2">
                        {filtered.map((p) => {
                          const pct = p.totalTasks ? Math.round((p.completedTasks / p.totalTasks) * 100) : 0;
                          const done = p.totalTasks > 0 && p.completedTasks >= p.totalTasks;
                          return (
                            <li key={p.id} className="group flex flex-col justify-between rounded-xl border border-border/90 bg-card p-4 transition-colors hover:border-primary/40">
                              <div>
                                <div className="flex items-start justify-between gap-2">
                                  <Link href={`/projects/${p.id}`} className="focus-ring min-w-0 font-display text-base font-bold group-hover:text-primary">
                                    <span className="line-clamp-1">{p.title}</span>
                                  </Link>
                                  <span className="shrink-0 rounded-md bg-secondary px-2 py-0.5 font-mono text-[10px] font-medium text-secondary-foreground">{p.language}</span>
                                </div>
                                <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-muted-foreground">{p.idea}</p>
                                {p.aiModel && (
                                  <p className="mt-2 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                                    <Sparkles className="h-3 w-3 text-primary" aria-hidden /> {modelLabel(p.aiProvider, p.aiModel)}
                                  </p>
                                )}
                              </div>
                              <div className="mt-4 space-y-3">
                                <div>
                                  <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                                    <span className="inline-flex items-center gap-1">
                                      {done ? <CheckCircle2 className="h-3.5 w-3.5 text-primary" aria-hidden /> : <Circle className="h-3.5 w-3.5" aria-hidden />}
                                      {p.completedTasks} / {p.totalTasks} steps
                                    </span>
                                    <span className="font-mono">{pct}%</span>
                                  </div>
                                  <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
                                    <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                                  </div>
                                </div>
                                <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                                  {mode === "account" ? (
                                    <ProjectWorkspaceMove project={p} workspaces={workspaces.data ?? []} />
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><FolderGit2 className="h-3 w-3" aria-hidden /> Guest browser</span>
                                  )}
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
              </div>

              <aside className="space-y-4">
                <section className="rounded-xl border border-border bg-card p-4" aria-labelledby="plan-card-heading">
                  <div className="flex items-center justify-between">
                    <h2 id="plan-card-heading" className="font-display text-base font-bold">Your plan</h2>
                    <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">{plan?.name ?? "Free"}</span>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">{plan?.tagline ?? "Start free and upgrade when you need more room."}</p>
                  <div className="mt-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Credits today</span>
                      <span className="font-mono">{credits?.unlimited ? "Unlimited" : `${credits?.available ?? 0} / ${credits?.dailyCap ?? 0}`}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${credits?.unlimited ? 100 : Math.min(100, ((credits?.available ?? 0) / Math.max(1, credits?.dailyCap ?? 1)) * 100)}%` }} />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Projects</span>
                      <span className="font-mono">{list.length} / {projectLimit}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Rate limit</span>
                      <span className="font-mono">{plan?.maxRunsPer10Min ?? 15} / 10 min</span>
                    </div>
                  </div>
                  <Link href="/pricing" className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-border px-3 py-2 text-xs font-semibold hover:bg-muted">
                    Compare plans <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                </section>

                <section className="rounded-xl border border-border bg-card p-4" aria-labelledby="quick-actions-heading">
                  <h2 id="quick-actions-heading" className="font-display text-base font-bold">Quick actions</h2>
                  <div className="mt-3 space-y-1.5">
                    <button type="button" onClick={() => setLocation("/onboarding")} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs font-medium hover:bg-muted">
                      <Plus className="h-3.5 w-3.5 text-primary" aria-hidden /> New custom project
                    </button>
                    <button type="button" onClick={() => setLocation("/onboarding?sample=1")} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs font-medium hover:bg-muted">
                      <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden /> Guided expense tracker
                    </button>
                    <Link href={latest ? `/projects/${latest.id}` : "/onboarding"} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs font-medium hover:bg-muted">
                      <FolderGit2 className="h-3.5 w-3.5 text-primary" aria-hidden /> Import from GitHub
                    </Link>
                    <Link href="/account" className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs font-medium hover:bg-muted">
                      <Gauge className="h-3.5 w-3.5 text-primary" aria-hidden /> View usage
                    </Link>
                  </div>
                </section>

                <section className="rounded-xl border border-border bg-card p-4" aria-labelledby="tips-heading">
                  <h2 id="tips-heading" className="flex items-center gap-1.5 font-display text-base font-bold"><BookOpen className="h-4 w-4 text-primary" aria-hidden /> Learning tip</h2>
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">
                    Ask for a hint before a solution. Explaining the idea in your own words is the fastest way to find the gap.
                  </p>
                  <p className="mt-2 inline-flex items-center gap-1 text-[11px] text-muted-foreground"><ShieldCheck className="h-3 w-3" aria-hidden /> Solutions unlock after a real attempt.</p>
                </section>
              </aside>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}

function Stat({ icon, label, value, hint }: { icon: ReactNode; label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{icon} {label}</p>
      <p className="font-display mt-2 text-2xl font-bold">{value}</p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );
}
