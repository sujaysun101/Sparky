import { pgTable, text, timestamp, integer, boolean, jsonb, uniqueIndex, index, check, primaryKey } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appUsers, workspaces } from "./workspaces";

export const guestSessions = pgTable("guest_sessions", {
  id: text("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, t => [
  index("guest_sessions_expires_idx").on(t.expiresAt),
]);
export const projects = pgTable("projects", {
  id: text("id").primaryKey(),
  guestId: text("guest_id").references(() => guestSessions.id, { onDelete: "cascade" }),
  userId: text("user_id").references(() => appUsers.id, { onDelete: "cascade" }),
  workspaceId: text("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
  createdBy: text("created_by").references(() => appUsers.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  idea: text("idea").notNull(),
  language: text("language").notNull(),
  level: text("level").notNull(),
  planSource: text("plan_source").notNull(),
  aiProvider: text("ai_provider"),
  aiModel: text("ai_model"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index("projects_guest_idx").on(t.guestId),
  index("projects_user_idx").on(t.userId),
  index("projects_workspace_idx").on(t.workspaceId),
  check("projects_single_owner_check", sql`num_nonnulls(${t.guestId}, ${t.userId}, ${t.workspaceId}) = 1`),
]);
export const milestones = pgTable("milestones", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  position: integer("position").notNull(),
}, t => [
  index("milestones_project_idx").on(t.projectId),
]);
export const tasks = pgTable("tasks", {
  id: text("id").primaryKey(),
  milestoneId: text("milestone_id").notNull().references(() => milestones.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description").notNull(),
  concepts: jsonb("concepts").notNull(),
  completed: boolean("completed").notNull().default(false),
  position: integer("position").notNull(),
}, t => [
  index("tasks_milestone_idx").on(t.milestoneId),
]);
// Stable concept identity. Tasks still carry free-text concepts for backward
// compatibility; mastery, debt and course nodes join through this table.
export const concepts = pgTable("concepts", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  check("concepts_slug_length_check", sql`char_length(${t.slug}) BETWEEN 1 AND 80`),
]);
export const taskConcepts = pgTable("task_concepts", {
  taskId: text("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  conceptId: text("concept_id").notNull().references(() => concepts.id, { onDelete: "cascade" }),
}, t => [
  primaryKey({ columns: [t.taskId, t.conceptId] }),
  index("task_concepts_concept_idx").on(t.conceptId),
]);
export const drafts = pgTable("drafts", {
  projectId: text("project_id").primaryKey().references(() => projects.id, { onDelete: "cascade" }),
  code: text("code").notNull().default(""),
  question: text("question").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const projectFiles = pgTable("project_files", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  path: text("path").notNull(),
  language: text("language").notNull(),
  content: text("content").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("project_files_path_idx").on(t.projectId, t.path),
  index("project_files_project_idx").on(t.projectId),
  check("project_files_path_length_check", sql`char_length(${t.path}) BETWEEN 1 AND 240`),
]);
export const runs = pgTable("runs", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  question: text("question").notNull(),
  code: text("code").notNull(),
  mode: text("mode").notNull(),
  taskId: text("task_id"),
  openPath: text("open_path"),
  status: text("status").notNull().default("running"),
  error: text("error"),
  attempt: integer("attempt").notNull().default(1),
  simulated: boolean("simulated").notNull().default(false),
  workerId: text("worker_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("runs_idempotency_idx").on(t.projectId, t.idempotencyKey),
  index("runs_project_created_idx").on(t.projectId, t.createdAt),
  check("runs_mode_check", sql`${t.mode} IN ('hint', 'explain', 'solution', 'generate')`),
]);
export const tutorMessages = pgTable("tutor_messages", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  runId: text("run_id").notNull().references(() => runs.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  content: text("content").notNull(),
  guidance: jsonb("guidance"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("messages_run_role_idx").on(t.runId, t.role),
  index("tutor_messages_project_created_idx").on(t.projectId, t.createdAt),
]);
export const runEvents = pgTable("run_events", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull().references(() => runs.id, { onDelete: "cascade" }),
  step: text("step").notNull(),
  label: text("label").notNull(),
  status: text("status").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  durationMs: integer("duration_ms"),
  summary: text("summary").notNull(),
  attempt: integer("attempt").notNull(),
  details: jsonb("details"),
}, t => [index("events_run_idx").on(t.runId)]);

// Append-only assist accounting. A run-bound action is unique per attempt so a
// retried request cannot double-charge. Balance is derived, never asserted.
export const assistLedger = pgTable("assist_ledger", {
  id: text("id").primaryKey(),
  scopeKind: text("scope_kind").notNull(),
  scopeId: text("scope_id").notNull(),
  runId: text("run_id").references(() => runs.id, { onDelete: "set null" }),
  attempt: integer("attempt").notNull().default(1),
  action: text("action").notNull(),
  credits: integer("credits").notNull(),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  check("assist_ledger_scope_check", sql`${t.scopeKind} IN ('guest', 'user')`),
  check("assist_ledger_action_check", sql`${t.action} IN ('hint', 'explain', 'solution', 'generate', 'hint_free', 'earn', 'refund', 'grant', 'admin_free')`),
  index("assist_ledger_scope_day_idx").on(t.scopeKind, t.scopeId, t.createdAt),
  uniqueIndex("assist_ledger_event_idx").on(t.scopeKind, t.scopeId, t.runId, t.attempt, t.action).where(sql`${t.runId} IS NOT NULL`),
]);

// Review debt created by a solution reveal or a stuck-mode worked example.
// Debt is cleared only by an unassisted pass on the same concept.
export const assistedDebt = pgTable("assisted_debt", {
  id: text("id").primaryKey(),
  scopeKind: text("scope_kind").notNull(),
  scopeId: text("scope_id").notNull(),
  projectId: text("project_id").references(() => projects.id, { onDelete: "cascade" }),
  conceptId: text("concept_id").references(() => concepts.id, { onDelete: "set null" }),
  runId: text("run_id").references(() => runs.id, { onDelete: "set null" }),
  reason: text("reason").notNull(),
  // Learner-written characters already recorded when the debt was opened. A
  // later pass must add more than this to count as unassisted progress.
  userCharsAtCreation: integer("user_chars_at_creation").notNull().default(0),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  check("assisted_debt_scope_check", sql`${t.scopeKind} IN ('guest', 'user')`),
  index("assisted_debt_scope_idx").on(t.scopeKind, t.scopeId, t.createdAt),
  index("assisted_debt_concept_idx").on(t.conceptId),
]);

// Lifetime attribution of characters inserted into a project, derived by
// diffing each save against the previous stored content. It measures how much
// writing was assisted, not the current composition of the files.
export const codeProvenance = pgTable("code_provenance", {
  projectId: text("project_id").primaryKey().references(() => projects.id, { onDelete: "cascade" }),
  userChars: integer("user_chars").notNull().default(0),
  aiChars: integer("ai_chars").notNull().default(0),
  pastedChars: integer("pasted_chars").notNull().default(0),
  lastUserSaveAt: timestamp("last_user_save_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const feedback = pgTable("feedback", {
  id: text("id").primaryKey(),
  name: text("name"),
  email: text("email").notNull(),
  message: text("message").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const siteSettings = pgTable("site_settings", {
  id: text("id").primaryKey(),
  maintenanceMode: boolean("maintenance_mode").notNull().default(false),
  aiEnabled: boolean("ai_enabled").notNull().default(true),
  guestAccessEnabled: boolean("guest_access_enabled").notNull().default(true),
  maxProjectsPerWorkspace: integer("max_projects_per_workspace").notNull().default(10),
  maxRunsPer10Min: integer("max_runs_per_10min").notNull().default(15),
  announcementBanner: text("announcement_banner"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const activityLogs = pgTable("activity_logs", {
  id: text("id").primaryKey(),
  actorHash: text("actor_hash").notNull(),
  actorKind: text("actor_kind").notNull(),
  eventType: text("event_type").notNull(),
  status: text("status").notNull().default("ok"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index("activity_logs_created_idx").on(t.createdAt),
  index("activity_logs_actor_idx").on(t.actorHash),
  index("activity_logs_event_idx").on(t.eventType),
]);

export const suspendedActors = pgTable("suspended_actors", {
  actorHash: text("actor_hash").primaryKey(),
  reason: text("reason").notNull().default("Suspended by administrator"),
  suspendedAt: timestamp("suspended_at", { withTimezone: true }).notNull().defaultNow(),
});
