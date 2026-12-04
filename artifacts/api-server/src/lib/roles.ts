// Deterministic account, role and plan policy. No database or provider
// dependency so every rule is unit-testable.
export type AccountRole = "admin" | "user";
export type PlanId = "free" | "pro" | "team";

export const DEFAULT_ROLE: AccountRole = "user";
export const DEFAULT_PLAN: PlanId = "free";

// The first operator account is bootstrapped by email so a fresh database can
// never lock every admin out. It can be overridden in the environment.
export const BOOTSTRAP_ADMIN_EMAIL = (process.env.BOOTSTRAP_ADMIN_EMAIL || "sujay9sundar@gmail.com").toLowerCase();

export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? "").trim().toLowerCase();
}

export function isBootstrapAdminEmail(email: string | null | undefined, bootstrap = BOOTSTRAP_ADMIN_EMAIL): boolean {
  const normalized = normalizeEmail(email);
  return Boolean(normalized) && normalized === normalizeEmail(bootstrap);
}

export function normalizeRole(value: unknown): AccountRole {
  return value === "admin" ? "admin" : "user";
}

export function normalizePlan(value: unknown): PlanId {
  return value === "pro" || value === "team" ? value : "free";
}

// The bootstrap email is always an admin, even if a row was changed by hand.
export function resolveRole(stored: unknown, email: string | null | undefined): AccountRole {
  if (isBootstrapAdminEmail(email)) return "admin";
  return normalizeRole(stored);
}

// Local preview only. When GUEST_ONLY=1 every request is an anonymous guest, so
// there is no signed-in admin account to exercise unlimited assist. Setting
// DEMO_UNLIMITED=1 makes those guest sessions unlimited too. The GUEST_ONLY
// guard is what keeps this unreachable on a real deployment, where someone
// signs in and the database decides the role.
export function demoGuestUnlimited(): boolean {
  return process.env.GUEST_ONLY === "1" && process.env.DEMO_UNLIMITED === "1";
}

export interface Plan {
  id: PlanId;
  name: string;
  tagline: string;
  priceMonthlyUsd: number;
  dayOneCredits: number;
  dailyCredits: number;
  dailyCap: number;
  maxProjectsPerWorkspace: number;
  maxRunsPer10Min: number;
  featured: boolean;
  features: string[];
}

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Free",
    tagline: "Learn the fundamentals without a card.",
    priceMonthlyUsd: 0,
    dayOneCredits: 40,
    dailyCredits: 100,
    dailyCap: 150,
    maxProjectsPerWorkspace: 10,
    maxRunsPer10Min: 15,
    featured: false,
    features: [
      "100 assist credits per day",
      "5 free hints when credits run out",
      "Up to 10 projects per workspace",
      "Hints, explanations, solutions and small generations",
    ],
  },
  pro: {
    id: "pro",
    name: "Pro",
    tagline: "For learners shipping real projects.",
    priceMonthlyUsd: 19,
    dayOneCredits: 100,
    dailyCredits: 250,
    dailyCap: 300,
    maxProjectsPerWorkspace: 50,
    maxRunsPer10Min: 30,
    featured: true,
    features: [
      "250 assist credits per day",
      "5 free hints when credits run out",
      "Up to 50 projects per workspace",
      "Higher run rate and priority model access",
    ],
  },
  team: {
    id: "team",
    name: "Team",
    tagline: "Shared workspaces with operator controls.",
    priceMonthlyUsd: 49,
    dayOneCredits: 150,
    dailyCredits: 500,
    dailyCap: 550,
    maxProjectsPerWorkspace: 200,
    maxRunsPer10Min: 60,
    featured: false,
    features: [
      "500 assist credits per day",
      "Shared team workspaces and invites",
      "Up to 200 projects per workspace",
      "Role and plan management",
    ],
  },
};

export const PLAN_ORDER: PlanId[] = ["free", "pro", "team"];

export function planFor(id: unknown): Plan {
  return PLANS[normalizePlan(id)];
}

export function grantForPlan(plan: PlanId, ageDays: number): number {
  const selected = planFor(plan);
  return ageDays < 1 ? selected.dayOneCredits : selected.dailyCredits;
}

export function planAllowsProject(plan: PlanId, projectCount: number): boolean {
  return projectCount < planFor(plan).maxProjectsPerWorkspace;
}

export function planCatalog(): Plan[] {
  return PLAN_ORDER.map(id => PLANS[id]);
}
