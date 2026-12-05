import type { ReactNode } from "react";
import { Link } from "wouter";
import { ArrowLeft, Coins, Gauge, FolderKanban, Users, ShieldCheck, Sparkles, Loader2 } from "lucide-react";
import { useGetAccount, useListPlans } from "@workspace/api-client-react";
import { Logo } from "@/pages/home";

export default function AccountPage() {
  const account = useGetAccount();
  const plans = useListPlans();
  const data = account.data;

  return (
    <main className="min-h-[100dvh] bg-background px-4 py-8 sm:px-8">
      <div className="mx-auto w-full max-w-5xl">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/workspace" aria-label="Back to dashboard" className="rounded p-1.5 hover:bg-muted"><ArrowLeft className="h-4 w-4" aria-hidden /></Link>
            <Logo />
          </div>
          <nav className="flex items-center gap-2 text-sm">
            <Link href="/pricing" className="rounded-md px-3 py-1.5 hover:bg-muted">Plans</Link>
            <Link href="/workspace" className="rounded-md bg-primary px-3 py-1.5 text-primary-foreground">Open workspace</Link>
          </nav>
        </header>

        <h1 className="font-display mt-10 text-3xl font-bold">Usage</h1>
        <p className="mt-1 text-sm text-muted-foreground">Your role, plan and today's assist budget. Credits reset at 00:00 UTC.</p>

        {account.isLoading && <div className="mt-8 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading account…</div>}
        {account.isError && (
          <p role="alert" className="mt-8 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
            Could not load your account. Check that the API is running and the schema is pushed.
          </p>
        )}

        {data && (
          <>
            <section className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Metric icon={<ShieldCheck className="h-4 w-4" />} label="Role" value={data.account.role === "admin" ? "Admin" : "User"} hint={data.account.role === "admin" ? "Full operator access" : "Learner access"} />
              <Metric icon={<Sparkles className="h-4 w-4" />} label="Plan" value={data.plan.name} hint={`$${data.plan.priceMonthlyUsd}/month`} />
              <Metric icon={<Coins className="h-4 w-4" />} label="Credits left today" value={data.credits.unlimited ? "Unlimited" : String(data.credits.available)} hint={data.credits.unlimited ? "Demo account: never depletes" : `${data.credits.spent} spent today`} />
              <Metric icon={<Gauge className="h-4 w-4" />} label="Tutor runs (30d)" value={String(data.runs30d)} hint={`${data.generations30d} solution/generate`} />
            </section>

            <section className="mt-6 grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-border bg-card p-5">
                <h2 className="font-display text-base font-bold">Today's budget</h2>
                <div className="mt-4 space-y-3 text-sm">
                  <Row label="Daily grant" value={String(data.credits.grant)} />
                  <Row label="Earned today" value={String(data.credits.earned)} />
                  <Row label="Spent today" value={String(data.credits.spent)} />
                  <Row label="Daily cap" value={String(data.credits.dailyCap)} />
                  <Row label="Free hints left" value={data.credits.unlimited ? "Unlimited" : String(data.credits.freeHintsRemaining)} />
                </div>
                <div className="mt-4 h-1.5 overflow-hidden rounded bg-muted">
                  <div
                    className="h-full rounded bg-primary transition-all"
                    style={{ width: `${data.credits.unlimited ? 100 : Math.min(100, (data.credits.available / Math.max(1, data.credits.dailyCap)) * 100)}%` }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card p-5">
                <h2 className="font-display text-base font-bold">Plan limits</h2>
                <div className="mt-4 space-y-3 text-sm">
                  <Row label="Projects per workspace" value={`${data.projectCount} / ${data.plan.maxProjectsPerWorkspace}`} />
                  <Row label="Workspaces" value={String(data.workspaceCount)} />
                  <Row label="Tutor runs / 10 min" value={String(data.plan.maxRunsPer10Min)} />
                  <Row label="Solution cost" value={`${data.credits.costs.solution} credits`} />
                  <Row label="Hint cost" value={`${data.credits.costs.hint} credit`} />
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link href="/pricing" className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden /> Compare plans
                  </Link>
                  {data.account.role === "admin" && (
                    <Link href="/admin" className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">
                      <Users className="h-3.5 w-3.5" aria-hidden /> Manage accounts
                    </Link>
                  )}
                </div>
              </div>
            </section>

            <section className="mt-6 rounded-xl border border-border bg-card p-5">
              <h2 className="font-display flex items-center gap-2 text-base font-bold"><FolderKanban className="h-4 w-4" aria-hidden /> Plan changes</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Sparky does not take card payments yet. An administrator changes a role or plan directly, and the server enforces the new limits on the next request.
                {data.account.role === "admin" ? " As an admin, you can change any account from Admin → Accounts." : " Ask the operator if you need a higher tier."}
              </p>
            </section>
          </>
        )}

        {plans.data && (
          <p className="mt-6 font-mono text-[11px] text-muted-foreground">
            Available tiers: {plans.data.plans.map((p) => p.name).join(" · ")}
          </p>
        )}
      </div>
    </main>
  );
}

function Metric({ icon, label, value, hint }: { icon: ReactNode; label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{icon} {label}</p>
      <p className="font-display mt-2 text-2xl font-bold">{value}</p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono tabular-nums">{value}</span>
    </div>
  );
}
