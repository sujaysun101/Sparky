import { Link } from "wouter";
import { Check, Sparkles, Shield, ArrowLeft, Loader2 } from "lucide-react";
import { useGetAccount, useListPlans } from "@workspace/api-client-react";
import { Logo } from "@/pages/home";

function price(value: number): string {
  return value === 0 ? "$0" : `$${value}`;
}

export default function PricingPage() {
  const plans = useListPlans();
  const account = useGetAccount();
  const currentPlan = account.data?.plan.id;

  return (
    <main className="min-h-[100dvh] bg-[radial-gradient(ellipse_at_top_left,hsl(var(--secondary)/.7),transparent_34rem)] px-4 py-8 sm:px-8">
      <div className="mx-auto w-full max-w-6xl">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/workspace" aria-label="Back to dashboard" className="rounded p-1.5 hover:bg-muted"><ArrowLeft className="h-4 w-4" aria-hidden /></Link>
            <Logo />
          </div>
          <nav className="flex items-center gap-2 text-sm">
            <Link href="/account" className="rounded-md px-3 py-1.5 hover:bg-muted">Usage</Link>
            <Link href="/workspace" className="rounded-md bg-primary px-3 py-1.5 text-primary-foreground">Open workspace</Link>
          </nav>
        </header>

        <section className="mt-12 max-w-2xl">
          <p className="font-mono text-[10px] uppercase tracking-[.2em] text-primary">Plans</p>
          <h1 className="font-display mt-3 text-4xl font-bold leading-tight">Learn more, lean on the tutor less.</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Every plan enforces the same guardrails. Higher tiers raise the daily assist budget, project count and request rate.
            Plans are provisioned by the operator; no payment is taken inside Sparky.
          </p>
        </section>

        {plans.isLoading ? (
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {[0, 1, 2].map((i) => <div key={i} className="h-80 animate-pulse rounded-2xl border border-border bg-card" />)}
          </div>
        ) : plans.isError ? (
          <p role="alert" className="mt-10 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
            Could not load plans. Check that the API is running and the schema is pushed.
          </p>
        ) : (
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {(plans.data?.plans ?? []).map((plan) => {
              const active = currentPlan === plan.id;
              return (
                <article
                  key={plan.id}
                  className={`relative flex flex-col rounded-2xl border bg-card p-5 ${plan.featured ? "border-primary/60 shadow-lg" : "border-border"}`}
                >
                  {plan.featured && (
                    <span className="absolute -top-2.5 left-5 inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary-foreground">
                      <Sparkles className="h-3 w-3" aria-hidden /> Popular
                    </span>
                  )}
                  <div className="flex items-baseline justify-between">
                    <h2 className="font-display text-lg font-bold">{plan.name}</h2>
                    {active && <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">Current</span>}
                  </div>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{plan.tagline}</p>
                  <p className="mt-4 flex items-baseline gap-1">
                    <span className="font-display text-3xl font-bold">{price(plan.priceMonthlyUsd)}</span>
                    <span className="text-xs text-muted-foreground">{plan.priceMonthlyUsd === 0 ? "forever" : "/ month"}</span>
                  </p>
                  <ul className="mt-4 space-y-2 text-sm">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 grid grid-cols-2 gap-2 border-t border-border pt-3 font-mono text-[11px] text-muted-foreground">
                    <span>{plan.dailyCredits} cr/day</span>
                    <span>{plan.maxProjectsPerWorkspace} projects</span>
                    <span>{plan.maxRunsPer10Min} req/10m</span>
                    <span>{plan.dailyCap} daily cap</span>
                  </div>
                  <div className="mt-5">
                    {active ? (
                      <span className="block rounded-md border border-border px-3 py-2 text-center text-sm text-muted-foreground">You are on this plan</span>
                    ) : account.data?.guest ? (
                      <Link href="/sign-up" className="block rounded-md bg-primary px-3 py-2 text-center text-sm font-medium text-primary-foreground">Create an account</Link>
                    ) : (
                      <Link href="/account" className="block rounded-md border border-border px-3 py-2 text-center text-sm font-medium hover:bg-muted">Request this plan</Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <section className="mt-10 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
          <Shield className="h-4 w-4 text-primary" aria-hidden />
          <span>Plans change limits, not learning rules. Solution and generation requests stay gated behind a real attempt on every tier.</span>
          {account.isLoading && <Loader2 className="ml-auto h-3.5 w-3.5 animate-spin" aria-hidden />}
        </section>
      </div>
    </main>
  );
}
