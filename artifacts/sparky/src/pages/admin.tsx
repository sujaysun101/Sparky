import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { UserButton, useUser } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import { getListAccountsQueryKey, useListAccounts, useUpdateAccount } from "@workspace/api-client-react";
import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Cpu,
  Database,
  FolderKanban,
  Lock,
  RefreshCw,
  Save,
  Shield,
  Sliders,
  Sparkles,
  Users,
  MessageSquare,
} from "lucide-react";
import NotFound from "@/pages/not-found";
import { Logo } from "@/pages/home";
import { SettingsControls } from "@/components/settings-modal";

interface AdminOverview {
  privacy: {
    encryptionAtRest: string;
    zeroKnowledgeTelemetry: boolean;
    userContentExposed: boolean;
  };
  health: {
    status: string;
    dbLatencyMs: number;
    uptimeSeconds: number;
    timestamp: string;
  };
  metrics: {
    totalUsers: number;
    activeGuests: number;
    totalWorkspaces: number;
    teamWorkspaces: number;
    totalProjects: number;
    projects24h: number;
    totalRuns: number;
    runs24h: number;
    totalMessages: number;
    totalFeedback: number;
    aiInputTokens: number;
    aiOutputTokens: number;
    aiTotalTokens: number;
    aiEstimatedCostUsd: number;
    avgAiLatencyMs: number;
  };
  breakdowns: {
    runsByStatus: Array<{ status: string; count: number }>;
    projectsByLanguage: Array<{ language: string; count: number }>;
    projectsByLevel: Array<{ level: string; count: number }>;
    runsByMode: Array<{ mode: string; count: number }>;
    dailyRuns: Array<{ day: string; runs: number }>;
  };
  recentActivity: Array<{
    id: string;
    actorHash: string;
    actorKind: string;
    eventType: string;
    status: string;
    metadata: Record<string, unknown> | null;
    createdAt: string;
  }>;
  actors: Array<{
    actorHash: string;
    actorKind: "user" | "guest";
    projectCount: number;
    runCount: number;
    lastActive: string;
    suspended: boolean;
    suspendedReason: string | null;
  }>;
  controls: {
    maintenanceMode: boolean;
    aiEnabled: boolean;
    guestAccessEnabled: boolean;
    maxProjectsPerWorkspace: number;
    maxRunsPer10Min: number;
    announcementBanner: string | null;
    updatedAt: string;
  };
}

function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m ${sec % 60}s`;
}

function formatNum(n: number): string {
  return n.toLocaleString();
}

export default function AdminPage() {
  const { isLoaded, isSignedIn } = useUser();
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);

  // Controls draft state
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(true);
  const [guestAccessEnabled, setGuestAccessEnabled] = useState(true);
  const [maxProjects, setMaxProjects] = useState(10);
  const [maxRuns, setMaxRuns] = useState(15);
  const [banner, setBanner] = useState("");
  const [savingControls, setSavingControls] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [suspendingHash, setSuspendingHash] = useState<string | null>(null);

  const loadOverview = useCallback(async (syncForm = false) => {
    try {
      const resp = await fetch("/api/admin/overview", { credentials: "include" });
      if (resp.status === 404 || resp.status === 401 || resp.status === 403) {
        setAuthorized(false);
        setLoading(false);
        return;
      }
      if (!resp.ok) {
        throw new Error(`Status ${resp.status}`);
      }
      const json = (await resp.json()) as AdminOverview;
      setAuthorized(true);
      setData(json);
      setError(null);
      if (syncForm) {
        setMaintenanceMode(json.controls.maintenanceMode);
        setAiEnabled(json.controls.aiEnabled);
        setGuestAccessEnabled(json.controls.guestAccessEnabled);
        setMaxProjects(json.controls.maxProjectsPerWorkspace);
        setMaxRuns(json.controls.maxRunsPer10Min);
        setBanner(json.controls.announcementBanner ?? "");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load admin overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      setAuthorized(false);
      setLoading(false);
      return;
    }
    void loadOverview(true);
  }, [isLoaded, isSignedIn, loadOverview]);

  useEffect(() => {
    if (!authorized || !autoRefresh) return;
    const id = window.setInterval(() => void loadOverview(false), 15_000);
    return () => window.clearInterval(id);
  }, [authorized, autoRefresh, loadOverview]);

  async function saveControls() {
    setSavingControls(true);
    setSaveNotice(null);
    try {
      const resp = await fetch("/api/admin/controls", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maintenanceMode,
          aiEnabled,
          guestAccessEnabled,
          maxProjectsPerWorkspace: Number(maxProjects),
          maxRunsPer10Min: Number(maxRuns),
          announcementBanner: banner.trim() || null,
        }),
      });
      if (!resp.ok) throw new Error("Failed to update controls.");
      setSaveNotice("Controls saved and live.");
      await loadOverview(true);
    } catch (e) {
      setSaveNotice(e instanceof Error ? e.message : "Error saving controls.");
    } finally {
      setSavingControls(false);
    }
  }

  async function toggleSuspend(actorHash: string, currentlySuspended: boolean) {
    setSuspendingHash(actorHash);
    try {
      const resp = await fetch(`/api/admin/actors/${encodeURIComponent(actorHash)}/suspend`, {
        method: currentlySuspended ? "DELETE" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: currentlySuspended ? undefined : JSON.stringify({ reason: "Suspended via admin console" }),
      });
      if (resp.ok) {
        await loadOverview(false);
      }
    } finally {
      setSuspendingHash(null);
    }
  }

  if (!isLoaded || (loading && authorized === null)) {
    return (
      <main className="grid min-h-[100dvh] place-items-center bg-background">
        <span className="text-sm text-muted-foreground">Loading…</span>
      </main>
    );
  }

  // Non-admins see a standard 404 page so the admin surface remains completely hidden.
  if (!authorized || !data) {
    return <NotFound />;
  }

  const completedRuns = data.breakdowns.runsByStatus.find((r) => r.status === "completed")?.count ?? 0;
  const successRate = data.metrics.totalRuns
    ? Math.round((completedRuns / data.metrics.totalRuns) * 100)
    : 100;

  return (
    <div className="min-h-[100dvh] bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border/80 bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-5 py-3.5 sm:px-8">
          <div className="flex items-center gap-3">
            <Link href="/workspace" className="focus-ring rounded-md">
              <Logo />
            </Link>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-primary">
              <Shield className="h-3 w-3" aria-hidden /> Operations Console
            </span>
            <span className="hidden items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-300 md:inline-flex">
              <Lock className="h-3 w-3" aria-hidden />
              {data.privacy.encryptionAtRest} Encrypted • Zero-Knowledge Telemetry
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                autoRefresh
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-border bg-card text-muted-foreground"
              }`}
            >
              Live: {autoRefresh ? "ON" : "OFF"}
            </button>
            <button
              type="button"
              onClick={() => void loadOverview(false)}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium hover:bg-secondary"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Refresh
            </button>
            <SettingsControls />
            <UserButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-5 py-7 sm:px-8">
        {error && (
          <div role="alert" className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4 shrink-0" /> {error}
          </div>
        )}

        {/* Privacy guarantee banner */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/70 px-4 py-3 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden />
            <span>
              <strong className="text-foreground">Privacy Shield Active:</strong> User projects, code drafts, tutor prompts, messages, and feedback are encrypted at rest ({data.privacy.encryptionAtRest}) and never decrypted or shown in this console. All actors appear only as irreversible HMAC hashes.
            </span>
          </div>
          <span className="font-mono text-[11px]">
            DB: {data.health.dbLatencyMs}ms • Uptime: {formatDuration(data.health.uptimeSeconds)}
          </span>
        </div>

        {/* KPI Cards */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Users & Guests</span>
              <Users className="h-4 w-4 text-primary" />
            </div>
            <p className="font-display mt-2 text-2xl font-bold">{formatNum(data.metrics.totalUsers)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              + {formatNum(data.metrics.activeGuests)} active guests
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Projects</span>
              <FolderKanban className="h-4 w-4 text-primary" />
            </div>
            <p className="font-display mt-2 text-2xl font-bold">{formatNum(data.metrics.totalProjects)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {formatNum(data.metrics.projects24h)} created in 24h
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Tutor Runs</span>
              <Sparkles className="h-4 w-4 text-primary" />
            </div>
            <p className="font-display mt-2 text-2xl font-bold">{formatNum(data.metrics.totalRuns)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {successRate}% success • {formatNum(data.metrics.runs24h)} in 24h
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>AI Usage & Cost</span>
              <Cpu className="h-4 w-4 text-primary" />
            </div>
            <p className="font-display mt-2 text-2xl font-bold">
              ${data.metrics.aiEstimatedCostUsd.toFixed(4)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {formatNum(data.metrics.aiTotalTokens)} tokens • avg {data.metrics.avgAiLatencyMs}ms
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Messages & Feedback</span>
              <MessageSquare className="h-4 w-4 text-primary" />
            </div>
            <p className="font-display mt-2 text-2xl font-bold">{formatNum(data.metrics.totalMessages)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {formatNum(data.metrics.totalFeedback)} feedback • {formatNum(data.metrics.teamWorkspaces)} teams
            </p>
          </div>
        </section>

        {/* Controls + Usage Breakdowns */}
        <section className="grid gap-6 lg:grid-cols-[1fr_1fr]">
          {/* Admin Controls */}
          <div className="rounded-xl border border-border bg-card p-5">
            <div className="flex items-center justify-between border-b border-border/70 pb-3">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-primary" />
                <h2 className="font-display text-base font-bold">Platform Controls</h2>
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">Live runtime config</span>
            </div>

            <div className="mt-4 space-y-4">
              <label className="flex items-center justify-between gap-3 rounded-lg border border-border/70 p-3">
                <div>
                  <p className="text-sm font-semibold">Maintenance Mode</p>
                  <p className="text-xs text-muted-foreground">Blocks all non-admin writes and shows maintenance banner.</p>
                </div>
                <input
                  type="checkbox"
                  checked={maintenanceMode}
                  onChange={(e) => setMaintenanceMode(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
              </label>

              <label className="flex items-center justify-between gap-3 rounded-lg border border-border/70 p-3">
                <div>
                  <p className="text-sm font-semibold">AI Tutor & Planner Enabled</p>
                  <p className="text-xs text-muted-foreground">Global kill switch for Gemini API calls.</p>
                </div>
                <input
                  type="checkbox"
                  checked={aiEnabled}
                  onChange={(e) => setAiEnabled(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
              </label>

              <label className="flex items-center justify-between gap-3 rounded-lg border border-border/70 p-3">
                <div>
                  <p className="text-sm font-semibold">Guest Project Creation</p>
                  <p className="text-xs text-muted-foreground">Allow unauthenticated visitors to start guest projects.</p>
                </div>
                <input
                  type="checkbox"
                  checked={guestAccessEnabled}
                  onChange={(e) => setGuestAccessEnabled(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    Max projects / workspace
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={maxProjects}
                    onChange={(e) => setMaxProjects(Number(e.target.value))}
                    className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    Max tutor runs / 10 min
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={maxRuns}
                    onChange={(e) => setMaxRuns(Number(e.target.value))}
                    className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  Announcement banner (optional)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={banner}
                  onChange={(e) => setBanner(e.target.value)}
                  placeholder="Leave blank to hide banner"
                  className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm"
                />
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-muted-foreground">{saveNotice ?? ""}</span>
                <button
                  type="button"
                  onClick={() => void saveControls()}
                  disabled={savingControls}
                  className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden />
                  {savingControls ? "Saving…" : "Save Controls"}
                </button>
              </div>
            </div>
          </div>

          {/* Usage Breakdowns */}
          <div className="rounded-xl border border-border bg-card p-5 space-y-5">
            <div className="flex items-center justify-between border-b border-border/70 pb-3">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-primary" />
                <h2 className="font-display text-base font-bold">Aggregated Usage Breakdown</h2>
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">Metadata only</span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Languages
                </h3>
                <ul className="mt-2 space-y-1.5 text-xs">
                  {data.breakdowns.projectsByLanguage.length === 0 ? (
                    <li className="text-muted-foreground">No projects yet</li>
                  ) : (
                    data.breakdowns.projectsByLanguage.map((row) => (
                      <li key={row.language} className="flex items-center justify-between rounded bg-secondary/50 px-2.5 py-1.5">
                        <span className="font-medium">{row.language}</span>
                        <span className="font-mono">{row.count}</span>
                      </li>
                    ))
                  )}
                </ul>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Tutor Modes
                </h3>
                <ul className="mt-2 space-y-1.5 text-xs">
                  {data.breakdowns.runsByMode.length === 0 ? (
                    <li className="text-muted-foreground">No runs yet</li>
                  ) : (
                    data.breakdowns.runsByMode.map((row) => (
                      <li key={row.mode} className="flex items-center justify-between rounded bg-secondary/50 px-2.5 py-1.5">
                        <span className="font-medium capitalize">{row.mode}</span>
                        <span className="font-mono">{row.count}</span>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Run Status Distribution
              </h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {data.breakdowns.runsByStatus.length === 0 ? (
                  <span className="text-xs text-muted-foreground">No runs recorded yet.</span>
                ) : (
                  data.breakdowns.runsByStatus.map((row) => (
                    <span
                      key={row.status}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/60 px-3 py-1 text-xs"
                    >
                      <span className="capitalize">{row.status}:</span>
                      <strong className="font-mono">{row.count}</strong>
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Anonymized Actors & Moderation */}
        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between border-b border-border/70 pb-3">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              <h2 className="font-display text-base font-bold">Anonymized Actors & Moderation</h2>
            </div>
            <span className="font-mono text-[11px] text-muted-foreground">
              Showing {data.actors.length} recent actors (HMAC-hashed IDs only)
            </span>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border/70 text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 pr-4">Actor Hash</th>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2 pr-4">Projects</th>
                  <th className="py-2 pr-4">Runs</th>
                  <th className="py-2 pr-4">Last Active</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {data.actors.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-muted-foreground">
                      No actors recorded yet.
                    </td>
                  </tr>
                ) : (
                  data.actors.map((actor) => (
                    <tr key={actor.actorHash}>
                      <td className="py-2.5 pr-4 font-mono font-medium">{actor.actorHash}</td>
                      <td className="py-2.5 pr-4 capitalize">{actor.actorKind}</td>
                      <td className="py-2.5 pr-4 font-mono">{actor.projectCount}</td>
                      <td className="py-2.5 pr-4 font-mono">{actor.runCount}</td>
                      <td className="py-2.5 pr-4 text-muted-foreground">
                        {new Date(actor.lastActive).toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-4">
                        {actor.suspended ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 font-medium text-destructive">
                            <Ban className="h-3 w-3" /> Suspended
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" /> Active
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          disabled={suspendingHash === actor.actorHash}
                          onClick={() => void toggleSuspend(actor.actorHash, actor.suspended)}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                            actor.suspended
                              ? "border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
                              : "border-destructive/40 text-destructive hover:bg-destructive/10"
                          }`}
                        >
                          {actor.suspended ? "Unsuspend" : "Suspend"}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Live Activity Stream */}
        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between border-b border-border/70 pb-3">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-primary" />
              <h2 className="font-display text-base font-bold">Live Anonymized Activity Stream</h2>
            </div>
            <span className="font-mono text-[11px] text-muted-foreground">
              Last {data.recentActivity.length} events • Zero user content
            </span>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border/70 text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 pr-4">Time</th>
                  <th className="py-2 pr-4">Actor Hash</th>
                  <th className="py-2 pr-4">Event</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2">Telemetry Metadata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {data.recentActivity.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-muted-foreground">
                      Activity events will stream here as users interact with Sparky.
                    </td>
                  </tr>
                ) : (
                  data.recentActivity.map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-2 pr-4 whitespace-nowrap text-muted-foreground">
                        {new Date(ev.createdAt).toLocaleTimeString()}
                      </td>
                      <td className="py-2 pr-4 font-mono">{ev.actorHash}</td>
                      <td className="py-2 pr-4 font-mono font-medium">{ev.eventType}</td>
                      <td className="py-2 pr-4">
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                            ev.status === "ok"
                              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              : "bg-destructive/10 text-destructive"
                          }`}
                        >
                          {ev.status}
                        </span>
                      </td>
                      <td className="py-2 font-mono text-[11px] text-muted-foreground">
                        {ev.metadata ? JSON.stringify(ev.metadata) : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <AccountsPanel />
      </main>
    </div>
  );
}

function AccountsPanel() {
  const qc = useQueryClient();
  const accounts = useListAccounts(undefined, { query: { queryKey: getListAccountsQueryKey() } });
  const update = useUpdateAccount();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function change(userId: string, data: { role?: "admin" | "user"; plan?: "free" | "pro" | "team" }) {
    setError(null);
    setNotice(null);
    try {
      await update.mutateAsync({ userId, data });
      await qc.invalidateQueries({ queryKey: getListAccountsQueryKey() });
      setNotice("Account updated. The new limits apply on the next request.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the account.");
    }
  }

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-primary" />
          <h2 className="font-display text-base font-bold">Accounts, Roles &amp; Plans</h2>
        </div>
        <span className="font-mono text-[11px] text-muted-foreground">{accounts.data?.accounts.length ?? 0} accounts · admin-only</span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        New accounts default to the <strong>user</strong> role on the <strong>Free</strong> plan. The bootstrap operator email is always an admin.
        Admin accounts get unlimited assist credits so demos are not interrupted; every use is still recorded in the ledger.
      </p>
      {notice && <p role="status" className="mt-2 rounded border border-emerald-500/30 bg-emerald-500/10 p-2 text-xs text-emerald-800 dark:text-emerald-200">{notice}</p>}
      {error && <p role="alert" className="mt-2 rounded border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive">{error}</p>}
      {accounts.isLoading && <p className="mt-3 text-sm text-muted-foreground">Loading accounts…</p>}
      {accounts.isError && <p role="alert" className="mt-3 text-sm text-destructive">Could not load accounts. Check the API and schema push.</p>}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border/70 text-[11px] uppercase text-muted-foreground">
            <tr>
              <th className="py-2 pr-4">Account</th>
              <th className="py-2 pr-4">Role</th>
              <th className="py-2 pr-4">Plan</th>
              <th className="py-2 pr-4">Projects</th>
              <th className="py-2 pr-4">Runs 30d</th>
              <th className="py-2">Credits 30d</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {(accounts.data?.accounts ?? []).map((account) => (
              <tr key={account.id}>
                <td className="py-2 pr-4">
                  <p className="font-medium">{account.email ?? "no email on file"}</p>
                  <p className="font-mono text-[10px] text-muted-foreground">{account.id}</p>
                </td>
                <td className="py-2 pr-4">
                  <select
                    aria-label={`Role for ${account.email ?? account.id}`}
                    value={account.role}
                    disabled={update.isPending}
                    onChange={(e) => void change(account.id, { role: e.target.value as "admin" | "user" })}
                    className="rounded border border-border bg-background px-2 py-1 text-xs"
                  >
                    <option value="user">user</option>
                    <option value="admin">admin</option>
                  </select>
                </td>
                <td className="py-2 pr-4">
                  <select
                    aria-label={`Plan for ${account.email ?? account.id}`}
                    value={account.plan}
                    disabled={update.isPending}
                    onChange={(e) => void change(account.id, { plan: e.target.value as "free" | "pro" | "team" })}
                    className="rounded border border-border bg-background px-2 py-1 text-xs"
                  >
                    {(accounts.data?.plans ?? []).map((plan) => (
                      <option key={plan.id} value={plan.id}>{plan.name}</option>
                    ))}
                  </select>
                </td>
                <td className="py-2 pr-4 font-mono">{account.projectCount}</td>
                <td className="py-2 pr-4 font-mono">{account.runs30d}</td>
                <td className="py-2 font-mono">{account.credits30d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
