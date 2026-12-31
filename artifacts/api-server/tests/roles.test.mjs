import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BOOTSTRAP_ADMIN_EMAIL,
  DEFAULT_PLAN,
  DEFAULT_ROLE,
  PLANS,
  demoGuestUnlimited,
  grantForPlan,
  isBootstrapAdminEmail,
  normalizePlan,
  normalizeRole,
  planAllowsProject,
  planCatalog,
  planFor,
  resolveRole,
} from "../src/lib/roles.ts";
import { hasTeamOwnerAccess } from "../src/lib/workspace-access.ts";

test("the bootstrap operator email is always an admin", () => {
  assert.equal(BOOTSTRAP_ADMIN_EMAIL, "sujay9sundar@gmail.com");
  assert.equal(isBootstrapAdminEmail("sujay9sundar@gmail.com"), true);
  assert.equal(isBootstrapAdminEmail("SUJAY9SUNDAR@GMAIL.COM"), true);
  assert.equal(isBootstrapAdminEmail("someone@example.com"), false);
  assert.equal(isBootstrapAdminEmail(null), false);
  assert.equal(resolveRole("user", "sujay9sundar@gmail.com"), "admin");
  assert.equal(resolveRole("admin", "someone@example.com"), "admin");
  assert.equal(resolveRole("user", "someone@example.com"), "user");
  assert.equal(resolveRole("nonsense", null), "user");
});

test("new accounts default to a learner on the free plan", () => {
  assert.equal(DEFAULT_ROLE, "user");
  assert.equal(DEFAULT_PLAN, "free");
  assert.equal(normalizeRole(undefined), "user");
  assert.equal(normalizeRole("admin"), "admin");
  assert.equal(normalizePlan(undefined), "free");
  assert.equal(normalizePlan("pro"), "pro");
  assert.equal(normalizePlan("team"), "team");
  assert.equal(normalizePlan("enterprise"), "free");
});

test("the plan catalog is ordered and internally consistent", () => {
  const catalog = planCatalog();
  assert.deepEqual(catalog.map((plan) => plan.id), ["free", "pro", "team"]);
  assert.equal(catalog.filter((plan) => plan.featured).length, 1);
  for (const plan of catalog) {
    assert.equal(planFor(plan.id).name, plan.name);
    assert.ok(plan.dayOneCredits <= plan.dailyCredits);
    assert.ok(plan.dailyCredits <= plan.dailyCap);
    assert.ok(plan.maxProjectsPerWorkspace > 0);
    assert.ok(plan.maxRunsPer10Min > 0);
  }
  // Limits only ever rise with the tier; no downgrade surprises.
  const free = planFor("free");
  const pro = planFor("pro");
  const team = planFor("team");
  assert.ok(pro.dailyCredits > free.dailyCredits && team.dailyCredits > pro.dailyCredits);
  assert.ok(pro.maxProjectsPerWorkspace > free.maxProjectsPerWorkspace);
  assert.ok(team.maxProjectsPerWorkspace > pro.maxProjectsPerWorkspace);
});

test("credits use the day-one grant only on the first day", () => {
  assert.equal(grantForPlan("free", 0), PLANS.free.dayOneCredits);
  assert.equal(grantForPlan("free", 0.9), PLANS.free.dayOneCredits);
  assert.equal(grantForPlan("free", 1), PLANS.free.dailyCredits);
  assert.equal(grantForPlan("pro", 0), PLANS.pro.dayOneCredits);
  assert.equal(grantForPlan("team", 2), PLANS.team.dailyCredits);
});

test("project limits are exclusive at the plan boundary", () => {
  const limit = PLANS.free.maxProjectsPerWorkspace;
  assert.equal(planAllowsProject("free", limit - 1), true);
  assert.equal(planAllowsProject("free", limit), false);
  assert.equal(planAllowsProject("team", limit), true);
});

test("guest unlimited credits require both the preview and the demo flag", () => {
  const saved = { guestOnly: process.env.GUEST_ONLY, demo: process.env.DEMO_UNLIMITED };
  const restore = () => {
    if (saved.guestOnly === undefined) delete process.env.GUEST_ONLY;
    else process.env.GUEST_ONLY = saved.guestOnly;
    if (saved.demo === undefined) delete process.env.DEMO_UNLIMITED;
    else process.env.DEMO_UNLIMITED = saved.demo;
  };
  try {
    delete process.env.GUEST_ONLY;
    delete process.env.DEMO_UNLIMITED;
    assert.equal(demoGuestUnlimited(), false);

    // A demo flag alone must never grant credits on a real deployment.
    process.env.DEMO_UNLIMITED = "1";
    assert.equal(demoGuestUnlimited(), false);

    process.env.GUEST_ONLY = "1";
    assert.equal(demoGuestUnlimited(), true);

    process.env.DEMO_UNLIMITED = "0";
    assert.equal(demoGuestUnlimited(), false);
  } finally {
    restore();
  }
});

test("workspace access requires an owner membership in a team", () => {
  assert.equal(hasTeamOwnerAccess({ kind: "team", role: "owner" }), true);
  assert.equal(hasTeamOwnerAccess({ kind: "team", role: "member" }), false);
  assert.equal(hasTeamOwnerAccess({ kind: "personal", role: "owner" }), false);
  assert.equal(hasTeamOwnerAccess(undefined), false);
});
