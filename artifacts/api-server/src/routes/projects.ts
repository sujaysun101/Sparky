import { Router, type IRouter, type Request } from "express";
import { CreateProjectBody, SaveDraftBody, SaveDraftResponse, UpdateTaskBody, UpdateTaskResponse, StartRunBody, MoveProjectToWorkspaceBody, ListProjectFilesResponse, CreateProjectFileBody, CreateProjectFileResponse, GetProjectFileResponse, UpdateProjectFileBody, UpdateProjectFileResponse } from "@workspace/api-zod";
import { createHash } from "node:crypto";
import { guest } from "../middlewares/guest";
import { query, uid, transaction, ownedProject, ownedRun, runView, workspace, projectList, recoverInterrupted, HttpError } from "../lib/store";
import { curatedPlan, generateJson, planSchema, ProviderFailure } from "../lib/ai";
import { launchRun, notifyRun, runEmitter, workerId } from "../lib/run-engine";
import { decryptText, encryptText } from "../lib/crypto";
import { getSiteControls, recordActivity } from "../lib/site-controls";
import {
  languageFromPath,
  normalizeProjectPath,
  starterFile,
  MAX_FILES_PER_PROJECT,
  MAX_FILE_BYTES,
  MAX_PROJECT_BYTES,
} from "../lib/file-map";
import { conceptSlug, normalizeConceptName } from "../lib/concepts";
import { hasMeaningfulAttempt, isAssistMode } from "../lib/assist-policy";
import { reserveAssist } from "../lib/assist";
import { recordProvenance, projectProvenance, resolveAssistedDebt } from "../lib/provenance-db";
import { logger } from "../lib/logger";
import { getAccount } from "../lib/accounts";
import { planFor } from "../lib/roles";

const router: IRouter = Router();
router.use(guest);
const idParam = (value: unknown) => {
  if (typeof value !== "string" || !/^[a-f0-9-]{36}$/.test(value)) throw new HttpError(400, "Invalid identifier.");
  return value;
};
function validate<T>(schema: { safeParse: (data: unknown) => { success: true; data: T } | { success: false } }, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new HttpError(400, "Please check the request fields and size limits.");
  return result.data;
}
const fileMeta = (f: { id: string; path: string; language: string; content: string; updated_at: Date }) => ({
  id: f.id,
  path: f.path,
  language: f.language,
  size: Buffer.byteLength(f.content, "utf8"),
  updatedAt: f.updated_at.toISOString(),
});

router.get("/projects", async (req, res): Promise<void> => {
  res.json(await projectList(req.owner));
});
router.post("/projects", async (req, res): Promise<void> => {
  const input = validate(CreateProjectBody, req.body);
  if (!input.idea.trim()) throw new HttpError(400, "Describe something you want to build.");
  const controls = await getSiteControls();
  if (req.owner.kind === "guest" && !controls.guestAccessEnabled) {
    throw new HttpError(403, "Guest project creation is currently paused. Please sign in to continue.");
  }
  if (!input.sample && !controls.aiEnabled) {
    throw new HttpError(503, "AI project planning is temporarily paused by the administrator. Try the sample project instead.");
  }
  let projectWorkspaceId: string | null = null;
  let projectGuestId: string | null = null;
  let column: "guest_id" | "workspace_id";
  let scopeId: string;
  if (req.owner.kind === "user") {
    projectWorkspaceId = input.workspaceId ?? req.owner.personalWorkspaceId;
    const member = (await query(
      "SELECT workspace_id FROM workspace_members WHERE workspace_id=$1 AND user_id=$2",
      [projectWorkspaceId, req.owner.id],
    )).rows[0];
    if (!member) throw new HttpError(404, "Workspace not found.");
    column = "workspace_id";
    scopeId = projectWorkspaceId;
  } else {
    if (input.workspaceId) throw new HttpError(401, "Sign in to create a team project.");
    projectGuestId = req.owner.id;
    column = "guest_id";
    scopeId = req.owner.id;
  }
  const count = (await query(`SELECT count(*)::int AS n FROM projects WHERE ${column}=$1`, [scopeId])).rows[0].n;
  const account = req.owner.kind === "user" ? await getAccount(req.owner.id) : null;
  const plan = planFor(account?.plan ?? "free");
  const projectLimit = Math.max(controls.maxProjectsPerWorkspace, plan.maxProjectsPerWorkspace);
  if (count >= projectLimit) {
    throw new HttpError(429, `Your ${plan.name} plan allows up to ${projectLimit} projects per workspace. Upgrade the plan to add more.`);
  }
  let selectedPlan = curatedPlan;
  if (!input.sample) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        selectedPlan = planSchema.parse(await generateJson(
          `Create a small achievable learning project plan for the supplied idea, programming language and experience.
          Use 2-4 milestones of 1-4 short actionable tasks. Explain why every concept matters for this particular project.
          Respect the preferred language. No arbitrary code execution. Return JSON:
          {"title":"short project title","milestones":[{"title":"milestone","tasks":[{"title":"task","description":"actionable instruction","concepts":[{"name":"concept","why":"its relevance"}]}]}]}`,
          input,
          { providerId: input.aiProvider ?? null, modelId: input.aiModel ?? null },
        ));
        break;
      } catch (err) {
        if (err instanceof ProviderFailure && err.retryable && attempt < 2) {
          await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** attempt));
          continue;
        }
        if (err instanceof ProviderFailure) throw new HttpError(503, err.message);
        throw new HttpError(502, "The AI plan did not match the required format. Your idea is still in the form; please retry.");
      }
    }
  }
  const projectId = uid();
  const taskIds = selectedPlan.milestones.map(m => m.tasks.map(() => uid()));
  await transaction(async c => {
    const rawIdea = input.sample ? "Build a simple expense tracker." : input.idea;
    await c.query("INSERT INTO projects (id,guest_id,user_id,workspace_id,created_by,title,idea,language,level,plan_source,ai_provider,ai_model) VALUES ($1,$2,NULL,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
      [projectId, projectGuestId, projectWorkspaceId, req.owner.kind === "user" ? req.owner.id : null, encryptText(selectedPlan.title), encryptText(rawIdea), input.language, input.level, input.sample ? "curated" : "ai", input.aiProvider ?? null, input.aiModel ?? null]);
    for (let mi = 0; mi < selectedPlan.milestones.length; mi++) {
      const m = selectedPlan.milestones[mi]!;
      const mid = uid();
      await c.query("INSERT INTO milestones (id,project_id,title,position) VALUES ($1,$2,$3,$4)", [mid, projectId, m.title, mi]);
      for (let ti = 0; ti < m.tasks.length; ti++) {
        const t = m.tasks[ti]!;
        await c.query("INSERT INTO tasks (id,milestone_id,title,description,concepts,position) VALUES ($1,$2,$3,$4,$5,$6)",
          [taskIds[mi]![ti]!, mid, t.title, t.description, JSON.stringify(t.concepts), ti]);
      }
    }
    const starter = starterFile(input.language);
    const seedCode = input.sample ? starter.content : "";
    await c.query("INSERT INTO drafts (project_id,code,question) VALUES ($1,$2,'')", [projectId, encryptText(seedCode)]);
    await c.query("INSERT INTO project_files (id,project_id,path,language,content) VALUES ($1,$2,$3,$4,$5)",
      [uid(), projectId, starter.path, languageFromPath(starter.path), encryptText(seedCode)]);
  });
  // Concept links are a best-effort sidecar. A project must still be creatable
  // on a database where the concept tables have not been pushed yet.
  try {
    await transaction(async c => {
      for (let mi = 0; mi < selectedPlan.milestones.length; mi++) {
        const m = selectedPlan.milestones[mi]!;
        for (let ti = 0; ti < m.tasks.length; ti++) {
          const taskId = taskIds[mi]![ti]!;
          for (const concept of m.tasks[ti]!.concepts) {
            const name = normalizeConceptName(concept.name);
            if (!name) continue;
            const row = (await c.query(
              "INSERT INTO concepts (id,slug,name) VALUES ($1,$2,$3) ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name RETURNING id",
              [uid(), conceptSlug(name), name],
            )).rows[0];
            if (!row) continue;
            await c.query("INSERT INTO task_concepts (task_id,concept_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [taskId, row.id]);
          }
        }
      }
    });
  } catch (err) {
    logger.warn({ err, projectId }, "Concept graph tables are unavailable; project created without concept links");
  }
  await recordActivity({
    actorKind: req.owner.kind,
    actorRawId: req.owner.id,
    eventType: "project.created",
    status: "ok",
    metadata: { language: input.language, level: input.level, sample: Boolean(input.sample), aiProvider: input.aiProvider ?? null, aiModel: input.aiModel ?? null },
  });
  res.status(201).json(await workspace(projectId, req.owner));
});
router.get("/projects/:projectId", async (req, res): Promise<void> => {
  res.json(await workspace(idParam(req.params.projectId), req.owner));
});
router.patch("/projects/:projectId/workspace", async (req, res): Promise<void> => {
  const projectId = idParam(req.params.projectId);
  const input = validate(MoveProjectToWorkspaceBody, req.body);
  if (req.owner.kind !== "user") throw new HttpError(401, "Sign in to move a project between workspaces.");
  const project = await ownedProject(projectId, req.owner);
  const targetWorkspaceId = input.workspaceId ?? req.owner.personalWorkspaceId;
  const target = (await query(
    "SELECT w.id FROM workspaces w JOIN workspace_members wm ON wm.workspace_id=w.id WHERE w.id=$1 AND wm.user_id=$2",
    [targetWorkspaceId, req.owner.id],
  )).rows[0];
  if (!target) throw new HttpError(404, "Workspace not found.");

  if (project.workspace_id && project.workspace_id !== targetWorkspaceId) {
    const source = (await query(
      "SELECT w.kind,wm.role FROM workspaces w JOIN workspace_members wm ON wm.workspace_id=w.id WHERE w.id=$1 AND wm.user_id=$2",
      [project.workspace_id, req.owner.id],
    )).rows[0];
    if (source?.kind === "team" && source.role !== "owner") {
      throw new HttpError(403, "Only a team owner can move a shared project out of that team.");
    }
  }
  await query(
    "UPDATE projects SET workspace_id=$2,guest_id=NULL,user_id=NULL,created_by=COALESCE(created_by,$3) WHERE id=$1",
    [projectId, targetWorkspaceId, req.owner.id],
  );
  res.json(await workspace(projectId, req.owner));
});
router.put("/projects/:projectId/draft", async (req, res): Promise<void> => {
  const projectId = idParam(req.params.projectId);
  await ownedProject(projectId, req.owner);
  const input = validate(SaveDraftBody, req.body);
  await transaction(async c => {
    await c.query("UPDATE drafts SET code=$2,question=$3,updated_at=clock_timestamp() WHERE project_id=$1", [projectId, encryptText(input.code), encryptText(input.question)]);
    // Safe actual database error: the transaction rolls back the draft update.
    if (input.simulateSaveFailure) await c.query("SELECT 1 / 0");
  });
  const row = (await query("SELECT * FROM drafts WHERE project_id=$1", [projectId])).rows[0];
  res.json(SaveDraftResponse.parse({ code: decryptText(row.code), question: decryptText(row.question), updatedAt: row.updated_at.toISOString() }));
});
router.get("/projects/:projectId/files", async (req, res): Promise<void> => {
  const projectId = idParam(req.params.projectId);
  await ownedProject(projectId, req.owner);
  const { rows } = await query(
    "SELECT id,path,language,content,updated_at FROM project_files WHERE project_id=$1 ORDER BY path",
    [projectId],
  );
  res.json(ListProjectFilesResponse.parse(rows.map(row => fileMeta({ ...row, content: decryptText(row.content) }))));
});
router.post("/projects/:projectId/files", async (req, res): Promise<void> => {
  const projectId = idParam(req.params.projectId);
  await ownedProject(projectId, req.owner);
  const input = validate(CreateProjectFileBody, req.body);
  const path = normalizeProjectPath(input.path);
  const content = input.content ?? "";
  if (Buffer.byteLength(content, "utf8") > MAX_FILE_BYTES) {
    throw new HttpError(413, `A single file is limited to ${MAX_FILE_BYTES / 1000} KB.`);
  }
  const language = input.language?.trim().toLowerCase() || languageFromPath(path);
  const row = await transaction(async c => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`project-files:${projectId}`]);
    const count = (await c.query("SELECT count(*)::int AS n FROM project_files WHERE project_id=$1", [projectId])).rows[0].n;
    if (count >= MAX_FILES_PER_PROJECT) throw new HttpError(429, `Projects support up to ${MAX_FILES_PER_PROJECT} files.`);
    const existingRows = (await c.query("SELECT content FROM project_files WHERE project_id=$1", [projectId])).rows;
    const total = existingRows.reduce((sum, f) => sum + Buffer.byteLength(decryptText(f.content), "utf8"), 0);
    if (total + Buffer.byteLength(content, "utf8") > MAX_PROJECT_BYTES) {
      throw new HttpError(413, "This project has reached its total storage limit.");
    }
    const existing = (await c.query("SELECT id FROM project_files WHERE project_id=$1 AND path=$2", [projectId, path])).rows[0];
    if (existing) throw new HttpError(409, "A file with that path already exists.");
    const id = uid();
    return (await c.query(
      "INSERT INTO project_files (id,project_id,path,language,content) VALUES ($1,$2,$3,$4,$5) RETURNING id,path,language,content,updated_at",
      [id, projectId, path, language, encryptText(content)],
    )).rows[0];
  });
  res.status(201).json(CreateProjectFileResponse.parse(fileMeta({ ...row, content })));
});
router.get("/projects/:projectId/files/:fileId", async (req, res): Promise<void> => {
  const projectId = idParam(req.params.projectId);
  const fileId = idParam(req.params.fileId);
  await ownedProject(projectId, req.owner);
  const row = (await query(
    "SELECT id,path,language,content,updated_at FROM project_files WHERE id=$1 AND project_id=$2",
    [fileId, projectId],
  )).rows[0];
  if (!row) throw new HttpError(404, "File not found in this project.");
  const content = decryptText(row.content);
  res.json(GetProjectFileResponse.parse({ ...fileMeta({ ...row, content }), content }));
});
router.put("/projects/:projectId/files/:fileId", async (req, res): Promise<void> => {
  const projectId = idParam(req.params.projectId);
  const fileId = idParam(req.params.fileId);
  await ownedProject(projectId, req.owner);
  const input = validate(UpdateProjectFileBody, req.body);
  if (Buffer.byteLength(input.content, "utf8") > MAX_FILE_BYTES) {
    throw new HttpError(413, `A single file is limited to ${MAX_FILE_BYTES / 1000} KB.`);
  }
  const row = await transaction(async c => {
    const target = (await c.query("SELECT id,content FROM project_files WHERE id=$1 AND project_id=$2 FOR UPDATE", [fileId, projectId])).rows[0];
    if (!target) throw new HttpError(404, "File not found in this project.");
    const otherRows = (await c.query("SELECT content FROM project_files WHERE project_id=$1 AND id<>$2", [projectId, fileId])).rows;
    const total = otherRows.reduce((sum, f) => sum + Buffer.byteLength(decryptText(f.content), "utf8"), 0);
    if (total + Buffer.byteLength(input.content, "utf8") > MAX_PROJECT_BYTES) {
      throw new HttpError(413, "This project has reached its total storage limit.");
    }
    await recordProvenance(c, projectId, decryptText(target.content), input.content);
    return (await c.query(
      "UPDATE project_files SET content=$3,updated_at=clock_timestamp() WHERE id=$1 AND project_id=$2 RETURNING id,path,language,content,updated_at",
      [fileId, projectId, encryptText(input.content)],
    )).rows[0];
  });
  res.json(UpdateProjectFileResponse.parse(fileMeta({ ...row, content: input.content })));
});
router.delete("/projects/:projectId/files/:fileId", async (req, res): Promise<void> => {
  const projectId = idParam(req.params.projectId);
  const fileId = idParam(req.params.fileId);
  await ownedProject(projectId, req.owner);
  const { rowCount } = await query("DELETE FROM project_files WHERE id=$1 AND project_id=$2", [fileId, projectId]);
  if (!rowCount) throw new HttpError(404, "File not found in this project.");
  res.status(204).end();
});
router.get("/projects/:projectId/provenance", async (req, res): Promise<void> => {
  const projectId = idParam(req.params.projectId);
  await ownedProject(projectId, req.owner);
  res.json(await projectProvenance(projectId));
});
router.patch("/projects/:projectId/tasks/:taskId", async (req, res): Promise<void> => {
  const projectId = idParam(req.params.projectId);
  const taskId = idParam(req.params.taskId);
  await ownedProject(projectId, req.owner);
  const input = validate(UpdateTaskBody, req.body);
  const t = await transaction(async c => {
    const { rows } = await c.query("UPDATE tasks t SET completed=$3 FROM milestones m WHERE t.milestone_id=m.id AND t.id=$1 AND m.project_id=$2 RETURNING t.*", [taskId, projectId, input.completed]);
    const task = rows[0];
    if (task && input.completed) await resolveAssistedDebt(c, projectId, taskId);
    return task;
  });
  if (!t) throw new HttpError(404, "Task not found in this project.");
  res.json(UpdateTaskResponse.parse({ id: t.id, title: t.title, description: t.description, completed: t.completed, concepts: t.concepts }));
});
router.post("/projects/:projectId/runs", async (req, res): Promise<void> => {
  const received = new Date();
  const projectId = idParam(req.params.projectId);
  const input = validate(StartRunBody, req.body);
  if (!input.question.trim()) throw new HttpError(400, "Enter a question for your tutor.");
  const controls = await getSiteControls();
  if (!controls.aiEnabled && !input.simulateFailure) {
    throw new HttpError(503, "The AI tutor is temporarily paused by the administrator. Please try again shortly.");
  }
  const project = await ownedProject(projectId, req.owner);
  const runPlan = planFor(req.owner.kind === "user" ? (await getAccount(req.owner.id))?.plan : "free");
  const runLimit = Math.max(controls.maxRunsPer10Min, runPlan.maxRunsPer10Min);
  if (input.taskId) {
    const task = (await query("SELECT t.id FROM tasks t JOIN milestones m ON t.milestone_id=m.id WHERE t.id=$1 AND m.project_id=$2", [input.taskId, projectId])).rows[0];
    if (!task) throw new HttpError(400, "Choose a task belonging to this project.");
  }
  await recoverInterrupted(projectId);
  let openPath: string | null = null;
  if (input.openPath) {
    try { openPath = normalizeProjectPath(input.openPath); }
    catch (err) { throw new HttpError(400, err instanceof Error ? err.message : "Invalid open file path."); }
  }
  // Solution and generation are earned: the editor must contain a real attempt
  // beyond the starter scaffold. Hints and explanations stay ungated.
  if (input.mode === "solution" || input.mode === "generate") {
    const starter = starterFile(project.language);
    // Only treat the scaffold as the baseline when it is still present. A
    // learner who deleted it and typed their own code already made an attempt.
    const baseline = input.code.includes(starter.content) ? starter.content : "";
    const gate = hasMeaningfulAttempt(
      input.code,
      baseline,
      input.mode === "solution" ? "the full solution" : "generated code",
    );
    if (!gate.ok) throw new HttpError(403, gate.message);
  }
  const hash = createHash("sha256").update(JSON.stringify({ question: input.question, code: input.code, mode: input.mode, taskId: input.taskId ?? null, openPath, simulateFailure: input.simulateFailure ?? false })).digest("hex");
  const validated = new Date();
  const column = req.owner.kind === "guest" ? "guest_id" : "workspace_id";
  const scopeId = req.owner.kind === "guest" ? req.owner.id : project.workspace_id ?? req.owner.personalWorkspaceId;
  const result = await transaction(async c => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${column}:${scopeId}`]);
    const previous = (await c.query("SELECT id,input_hash FROM runs WHERE project_id=$1 AND idempotency_key=$2", [projectId, input.idempotencyKey])).rows[0];
    if (previous) {
      if (previous.input_hash !== hash) throw new HttpError(409, "This request key was already used for different content. Start a new request.");
      return { id: previous.id as string, created: false };
    }
    const count = (await c.query(`SELECT count(*)::int AS n FROM runs r JOIN projects p ON r.project_id=p.id WHERE p.${column}=$1 AND r.created_at>now()-interval '10 minutes'`, [scopeId])).rows[0].n;
    if (count >= runLimit) {
      await recordActivity({ actorKind: req.owner.kind, actorRawId: req.owner.id, eventType: "run.rate_limited", status: "rate_limited", metadata: { mode: input.mode } });
      throw new HttpError(429, `Rate limit reached: ${runLimit} tutor requests per 10 minutes. Please wait before sending another.`);
    }
    const running = (await c.query(`SELECT r.id FROM runs r JOIN projects p ON r.project_id=p.id WHERE p.${column}=$1 AND r.status='running' AND r.updated_at>now()-interval '3 minutes'`, [scopeId])).rows;
    if (running.length >= 2) throw new HttpError(429, "Two tutor requests are already running. Please wait for one to finish.");
    const runId = uid();
    await c.query("INSERT INTO runs (id,project_id,idempotency_key,input_hash,question,code,mode,task_id,open_path,simulated,worker_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
      [runId, projectId, input.idempotencyKey, hash, encryptText(input.question), encryptText(input.code), input.mode, input.taskId ?? null, openPath, input.simulateFailure ?? false, workerId]);
    // Charge inside the run transaction so a denial leaves no orphan run.
    await reserveAssist(c, {
      scope: { kind: req.owner.kind, id: req.owner.id },
      runId,
      attempt: 1,
      mode: input.mode,
    });
    await c.query("INSERT INTO tutor_messages (id,project_id,run_id,role,content) VALUES ($1,$2,$3,'user',$4)", [uid(), projectId, runId, encryptText(input.question)]);
    const finished = new Date();
    for (const e of [
      { step: "browser", label: "Learner's browser", start: received, end: received, summary: "Browser request received by Express. This timestamp is server receipt time, not network travel time." },
      { step: "validation", label: "Express validates request", start: received, end: validated, summary: "Input limits, mode, project ownership, task membership and idempotency key checked." },
      { step: "database", label: "PostgreSQL saves learner message", start: validated, end: finished, summary: "One run, one learner message and the submitted code were committed together." },
    ]) await c.query("INSERT INTO run_events (id,run_id,step,label,status,started_at,ended_at,duration_ms,summary,attempt) VALUES ($1,$2,$3,$4,'completed',$5,$6,$7,$8,1)",
      [uid(), runId, e.step, e.label, e.start, e.end, e.end.getTime() - e.start.getTime(), e.summary]);
    return { id: runId, created: true };
  });
  if (result.created) {
    await recordActivity({
      actorKind: req.owner.kind,
      actorRawId: req.owner.id,
      eventType: "run.started",
      status: "ok",
      metadata: { mode: input.mode, language: project.language, simulated: Boolean(input.simulateFailure) },
    });
    launchRun(result.id, !!input.simulateFailure);
  }
  res.status(202).json(await runView(result.id));
});
router.get("/runs/:runId", async (req, res): Promise<void> => {
  const id = idParam(req.params.runId);
  const run = await ownedRun(id, req.owner);
  await recoverInterrupted(run.project_id);
  res.json(await runView(id));
});
router.post("/runs/:runId/retry", async (req, res): Promise<void> => {
  const id = idParam(req.params.runId);
  const original = await ownedRun(id, req.owner);
  await recoverInterrupted(original.project_id);
  const column = req.owner.kind === "guest" ? "guest_id" : "workspace_id";
  const scopeId = req.owner.kind === "guest" ? req.owner.id : original.workspace_id ?? req.owner.personalWorkspaceId;
  const shouldLaunch = await transaction(async c => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${column}:${scopeId}`]);
    const run = (await c.query("SELECT * FROM runs WHERE id=$1 FOR UPDATE", [id])).rows[0];
    if (run.status === "running" || run.status === "completed") return false;
    if (run.attempt >= 5) throw new HttpError(429, "Retry limit reached for this run. Please send a new, focused question.");
    const other = (await c.query(`SELECT r.id FROM runs r JOIN projects p ON r.project_id=p.id WHERE p.${column}=$1 AND r.status='running' AND r.updated_at>now()-interval '3 minutes'`, [scopeId])).rows;
    if (other.length >= 2) throw new HttpError(429, "Please wait for a running request to finish.");
    await c.query("UPDATE runs SET status='running',error=NULL,attempt=attempt+1,worker_id=$2,updated_at=now() WHERE id=$1", [id, workerId]);
    // Each retry is a new attempt and a new charge. A failed attempt is refunded.
    await reserveAssist(c, {
      scope: { kind: req.owner.kind, id: req.owner.id },
      runId: id,
      attempt: run.attempt + 1,
      mode: isAssistMode(run.mode) ? run.mode : "hint",
    });
    return true;
  });
  if (shouldLaunch) {
    notifyRun(id);
    launchRun(id, false);
  }
  res.status(202).json(await runView(id));
});
router.post("/runs/:runId/displayed", async (req, res): Promise<void> => {
  const id = idParam(req.params.runId);
  await ownedRun(id, req.owner);
  await transaction(async c => {
    const run = (await c.query("SELECT status,attempt FROM runs WHERE id=$1 FOR UPDATE", [id])).rows[0];
    if (run.status !== "completed") throw new HttpError(409, "Only a completed response can be acknowledged.");
    const exists = (await c.query("SELECT id FROM run_events WHERE run_id=$1 AND step='display'", [id])).rows.length;
    if (!exists) await c.query("INSERT INTO run_events (id,run_id,step,label,status,started_at,ended_at,duration_ms,summary,attempt) VALUES ($1,$2,'display','Browser displays response','completed',statement_timestamp(),clock_timestamp(),GREATEST(0,EXTRACT(EPOCH FROM(clock_timestamp()-statement_timestamp()))*1000)::integer,'Browser confirmed that the saved assistant message was rendered. Duration is acknowledgement processing, not browser paint time.',$3)", [uid(), id, run.attempt]);
  });
  notifyRun(id);
  res.json(await runView(id));
});
router.get("/runs/:runId/events", async (req, res): Promise<void> => {
  const id = idParam(req.params.runId);
  const owned = await ownedRun(id, req.owner);
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
  let closed = false;
  let dirty = false;
  let wake: (() => void) | null = null;
  const eventName = `run:${id}`;
  const onEvent = () => {
    dirty = true;
    if (wake) { const fn = wake; wake = null; fn(); }
  };
  const onClose = () => {
    closed = true;
    if (wake) { const fn = wake; wake = null; fn(); }
  };
  runEmitter.on(eventName, onEvent);
  req.on("close", onClose);
  const waitForUpdate = () => new Promise<"event" | "timeout">((resolve) => {
    if (closed || dirty) { resolve("event"); return; }
    let settled = false;
    const done = (reason: "event" | "timeout") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (wake === onWake) wake = null;
      resolve(reason);
    };
    const onWake = () => done("event");
    const timer = setTimeout(() => done("timeout"), 5000);
    wake = onWake;
  });
  let last = "";
  const deadline = Date.now() + 50_000;
  let timeouts = 0;
  let shouldRecover = true;
  // Bounded connection lifetime; EventSource automatically reconnects and rehydrates.
  try {
    while (!closed && Date.now() < deadline) {
      dirty = false;
      try {
        if (shouldRecover) {
          await recoverInterrupted(owned.project_id);
          shouldRecover = false;
        }
        const run = await runView(id);
        const snapshot = JSON.stringify(run);
        if (snapshot !== last) { res.write(`event: run\ndata: ${snapshot}\n\n`); last = snapshot; }
        else res.write(": heartbeat\n\n");
        if (run.status !== "running") break;
      } catch {
        res.write("event: stream-error\ndata: {\"error\":\"Connection interrupted. Reconnecting will reload saved events.\"}\n\n");
        break;
      }
      const reason = await waitForUpdate();
      if (reason === "timeout") {
        timeouts++;
        if (timeouts % 2 === 0) shouldRecover = true;
      }
    }
  } finally {
    runEmitter.off(eventName, onEvent);
    req.off("close", onClose);
    res.end();
  }
});

export default router;
