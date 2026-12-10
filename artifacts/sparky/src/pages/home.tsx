import { Link } from "wouter";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Code2,
  FolderTree,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";

const guestPreview = import.meta.env.VITE_GUEST_ONLY === '1';

// The marketing page. Project creation and recent work live in the workspace,
// not here, so the landing page stays a clear front door.
export default function Home({ accountMode = false }: { accountMode?: boolean }) {
  return (
    <div className="min-h-[100dvh] grid-paper">
      <header className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-5 py-5 sm:px-8">
        <Logo />
        <div className="flex items-center gap-2.5">
          <nav aria-label="Account" className="flex items-center gap-2">
            {guestPreview && (
              <span className="hidden items-center gap-2 rounded-full border border-border/80 bg-card/80 px-3 py-1.5 text-xs font-medium text-muted-foreground lg:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden />
                Local guest preview
              </span>
            )}
            {accountMode ? (
              <Link href="/workspace" className="focus-ring inline-flex items-center rounded-md bg-primary px-3.5 py-1.5 text-sm font-semibold text-primary-foreground transition-colors hover:opacity-90">
                Open workspace
              </Link>
            ) : (
              <>
                <Link href="/sign-in" data-testid="link-sign-in" className="focus-ring inline-flex items-center rounded-md px-3.5 py-1.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted">
                  Sign in
                </Link>
                <Link href="/sign-up" data-testid="link-sign-up" className="focus-ring inline-flex items-center rounded-md bg-primary px-3.5 py-1.5 text-sm font-semibold text-primary-foreground transition-colors hover:opacity-90">
                  Create account
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 pb-20 pt-6 sm:px-8">
        <div className="grid items-center gap-12 lg:grid-cols-[.95fr_1.05fr] lg:gap-16">
          <section className="rise">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-primary/15 bg-card/75 px-3 py-1.5 text-xs font-semibold tracking-wide text-primary">
              <BookOpen className="h-3.5 w-3.5" aria-hidden /> A better way to learn by making
            </div>
            <h1 className="font-display max-w-xl text-[3.35rem] font-bold leading-[.92] sm:text-7xl">
              Make something.
              <br />
              <span className="text-primary">Know how it works.</span>
            </h1>
            <p className="mt-6 max-w-lg text-base leading-7 text-muted-foreground sm:text-lg">
              Turn a real idea into a small coding project. Learn the concepts as you go, one useful step at a time.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                href={accountMode ? "/workspace" : guestPreview ? "/workspace" : "/sign-up"}
                data-testid="link-continue-guest"
                className="focus-ring inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground shadow-[0_12px_24px_-14px_hsl(var(--primary))] transition-transform hover:-translate-y-0.5"
              >
                {accountMode || guestPreview ? "Open your workspace" : "Start learning free"}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <Link href="/pricing" className="focus-ring inline-flex items-center gap-2 rounded-full border border-border bg-card px-5 py-3 text-sm font-semibold transition-colors hover:bg-muted">
                See plans
              </Link>
            </div>
            <div className="mt-9 flex flex-wrap gap-x-5 gap-y-2 border-t border-border/70 pt-5 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><LockKeyhole className="h-3.5 w-3.5 text-secondary-foreground" aria-hidden /> Your code is never run on our servers</span>
              <span className="inline-flex items-center gap-1.5"><Users className="h-3.5 w-3.5 text-secondary-foreground" aria-hidden /> Teams are private until invited</span>
            </div>
          </section>

          <section className="rise surface-shadow overflow-hidden rounded-2xl border border-card-border/90 bg-card" style={{ animationDelay: "80ms" }} aria-label="Sparky workspace preview">
            <div className="flex items-center gap-2 border-b border-border bg-[hsl(222_22%_12%)] px-4 py-2.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[hsl(4_72%_58%)]" aria-hidden />
              <span className="h-2.5 w-2.5 rounded-full bg-[hsl(40_82%_56%)]" aria-hidden />
              <span className="h-2.5 w-2.5 rounded-full bg-[hsl(140_52%_46%)]" aria-hidden />
              <span className="ml-3 font-mono text-[11px] text-white/45">sparky / expense-tracker</span>
            </div>
            <div className="grid grid-cols-[132px_minmax(0,1fr)] text-xs sm:grid-cols-[160px_minmax(0,1fr)]">
              <div className="border-r border-border bg-[hsl(222_22%_14%)] px-3 py-4 font-mono text-[11px] text-white/55">
                <p className="mb-2 text-[10px] uppercase tracking-wider text-white/35">Explorer</p>
                <p className="flex items-center gap-1.5 text-white/80"><FolderTree className="h-3.5 w-3.5" aria-hidden /> src</p>
                <p className="ml-4 py-0.5">App.jsx</p>
                <p className="ml-4 py-0.5">ExpenseList.jsx</p>
                <p className="ml-4 py-0.5">budget.js</p>
                <p className="mt-2 flex items-center gap-1.5"><Code2 className="h-3.5 w-3.5" aria-hidden /> README.md</p>
              </div>
              <div className="min-w-0 bg-[hsl(222_24%_10%)] p-4 font-mono text-[11px] leading-6 text-white/70">
                <p><span className="text-[hsl(265_60%_72%)]">function</span> <span className="text-[hsl(190_65%_68%)]">totalSpent</span>(expenses) {"{"}</p>
                <p className="pl-4"><span className="text-[hsl(265_60%_72%)]">return</span> expenses.reduce((sum, item) =&gt; {"{"}</p>
                <p className="pl-8"><span className="text-[hsl(265_60%_72%)]">return</span> sum + item.amount;</p>
                <p className="pl-4">{"}"}, 0);</p>
                <p>{"}"}</p>
                <p className="mt-4 text-white/35">// Ask the tutor why reduce works here.</p>
                <div className="mt-5 rounded-lg border border-[hsl(14_78%_65%/.35)] bg-[hsl(14_78%_65%/.1)] p-3 font-sans text-[11px] leading-5 text-white/75">
                  <p className="flex items-center gap-1.5 font-semibold text-[hsl(14_78%_75%)]"><Sparkles className="h-3.5 w-3.5" aria-hidden /> Hint</p>
                  <p className="mt-1">You already know how to loop. What does reduce keep between steps?</p>
                </div>
              </div>
            </div>
          </section>
        </div>

        <section className="mt-20 grid gap-5 md:grid-cols-3" aria-label="How Sparky teaches">
          {[
            {
              n: "01",
              title: "From idea to clear steps",
              body: "Start with a guided project or describe your own app. Sparky turns it into ordered milestones and bite-sized tasks with the concepts behind each step.",
              icon: <Sparkles className="h-4 w-4" aria-hidden />,
            },
            {
              n: "02",
              title: "Hints before answers",
              body: "Hint, Explain, and Solution modes keep the thinking with you. Solution requests unlock only after a real attempt, and every request is logged.",
              icon: <ShieldCheck className="h-4 w-4" aria-hidden />,
            },
            {
              n: "03",
              title: "A real IDE, not a chat box",
              body: "Folders, tabs, autosave, GitHub import, and a tutor panel side by side. Ask about the file you are looking at and keep building.",
              icon: <Code2 className="h-4 w-4" aria-hidden />,
            },
          ].map((f) => (
            <article key={f.n} className="rounded-2xl border border-card-border/90 bg-card p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-secondary text-secondary-foreground">{f.icon}</span>
                <span className="font-mono text-[11px] font-semibold text-primary">{f.n}</span>
              </div>
              <h2 className="font-display mt-4 text-lg font-bold">{f.title}</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{f.body}</p>
            </article>
          ))}
        </section>

        <section className="mt-16 grid gap-8 rounded-2xl border border-border/80 bg-card/70 p-6 sm:p-8 lg:grid-cols-2">
          <div>
            <p className="font-mono text-[10px] font-medium uppercase tracking-[.18em] text-primary">Built for learners</p>
            <h2 className="font-display mt-2 text-2xl font-bold sm:text-3xl">The guardrails are the product.</h2>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Every feature has to answer one question: does this make you better at coding, or just do the coding for you?
            </p>
            <ul className="mt-5 space-y-2.5 text-sm text-muted-foreground">
              {[
                "Attempt gate before solutions and generated code",
                "Daily credit budget with honest usage logs",
                "Provenance tracking for code you wrote vs. code you accepted",
                "No learner code executed on the application server",
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl border border-border bg-background/60 p-5">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Supported languages</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {["JavaScript", "Python", "TypeScript", "HTML/CSS", "React", "SQL", "Java", "C++"].map((lang) => (
                <span key={lang} className="rounded-full border border-border bg-card px-3 py-1 font-mono text-xs text-foreground">
                  {lang}
                </span>
              ))}
            </div>
            <p className="mt-4 text-xs leading-5 text-muted-foreground">
              Tailored explanations for beginner, intermediate, and advanced learners. Bring your own AI provider or use the managed defaults.
            </p>
            <Link href={accountMode || guestPreview ? "/workspace" : "/sign-up"} className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
              Start a project <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/70">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs text-muted-foreground sm:px-8">
          <Logo />
          <div className="flex items-center gap-4">
            <Link href="/pricing" className="hover:text-foreground">Plans</Link>
            <Link href={accountMode || guestPreview ? "/workspace" : "/sign-up"} className="hover:text-foreground">Workspace</Link>
            {!accountMode && <Link href="/sign-in" className="hover:text-foreground">Sign in</Link>}
            {!accountMode && <Link href="/sign-up" className="hover:text-foreground">Create account</Link>}
            <span>Learn by building.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export function Logo() {
  return (
    <Link href="/" data-testid="link-home" className="flex items-center gap-2 font-display text-xl font-bold">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden><path d="M13 2 4 14h7l-1 8 9-12h-7z" fill="hsl(var(--primary))" /></svg>
      Sparky
    </Link>
  );
}
