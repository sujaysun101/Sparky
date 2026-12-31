import { pool, type PoolClient } from "@workspace/db";
import { GetWorkspaceResponse, GetRunResponse, ListProjectsResponse } from "@workspace/api-zod";
import { randomUUID } from "node:crypto";
import { decryptJson, decryptText } from "./crypto";
import { buildFileMap, languageFromPath, starterFile } from "./file-map";

export const uid = () => randomUUID();
export const query = pool.query.bind(pool);
export async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally { client.release(); }
}
export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export type ProjectOwner =
  | { kind: "guest"; id: string }
  | { kind: "user"; id: string; personalWorkspaceId: string };

export async function ensurePersonalWorkspace(client: PoolClient, userId: string): Promise<string> {
  await client.query(
    "INSERT INTO workspaces (id,name,kind,created_by) VALUES ($1,'Personal workspace','personal',$2) ON CONFLICT (created_by) WHERE kind='personal' DO NOTHING",
    [uid(), userId],
  );
  const personal = (await client.query(
    "SELECT id FROM workspaces WHERE created_by=$1 AND kind='personal'",
    [userId],
  )).rows[0];
  if (!personal) throw new Error("Could not establish the personal workspace.");

  await client.query(
    "INSERT INTO workspace_members (workspace_id,user_id,role) VALUES ($1,$2,'owner') ON CONFLICT (workspace_id,user_id) DO UPDATE SET role='owner'",
    [personal.id, userId],
  );
  await client.query(
    "UPDATE projects SET workspace_id=$1,user_id=NULL,created_by=COALESCE(created_by,$2) WHERE user_id=$2 AND guest_id IS NULL AND workspace_id IS NULL",
    [personal.id, userId],
  );
  return personal.id as string;
}

export async function ownedProject(projectId: string, owner: ProjectOwner) {
  const { rows } = owner.kind === "guest"
    ? await query("SELECT * FROM projects WHERE id=$1 AND guest_id=$2", [projectId, owner.id])
    : await query(
      `SELECT p.* FROM projects p
       WHERE p.id=$1 AND (
         p.user_id=$2 OR EXISTS (
           SELECT 1 FROM workspace_members wm
           WHERE wm.workspace_id=p.workspace_id AND wm.user_id=$2
         )
       )`,
      [projectId, owner.id],
    );
  if (!rows[0]) throw new HttpError(404, "Project not found in this session.");
  return rows[0];
}
export async function ownedRun(runId: string, owner: ProjectOwner) {
  const { rows } = owner.kind === "guest"
    ? await query(
      "SELECT r.* FROM runs r JOIN projects p ON r.project_id=p.id WHERE r.id=$1 AND p.guest_id=$2",
      [runId, owner.id],
    )
    : await query(
      `SELECT r.*,p.workspace_id FROM runs r JOIN projects p ON r.project_id=p.id
       WHERE r.id=$1 AND (
         p.user_id=$2 OR EXISTS (
           SELECT 1 FROM workspace_members wm
           WHERE wm.workspace_id=p.workspace_id AND wm.user_id=$2
         )
       )`,
      [runId, owner.id],
    );
  if (!rows[0]) throw new HttpError(404, "Run not found in this session.");
  return rows[0];
}
export async function recoverInterrupted(projectId: string) {
  await transaction(async c => {
    const stale = await c.query(
      `WITH stale AS (
         UPDATE runs
         SET status='interrupted',
             error='This request was interrupted. Your message and code are safe. Retry this run.',
             updated_at=now()
         WHERE project_id=$1 AND status='running' AND updated_at < now()-interval '3 minutes'
         RETURNING id, attempt
       ),
       updated_events AS (
         UPDATE run_events re
         SET status='failed',
             ended_at=now(),
             duration_ms=GREATEST(0,EXTRACT(EPOCH FROM (now()-re.started_at))*1000)::integer,
             summary='The server stopped before this step finished. Retry the run.'
         FROM stale
         WHERE re.run_id=stale.id AND re.status IN ('running','retrying')
       )
       SELECT id, attempt FROM stale`,
      [projectId],
    );
    if (stale.rows.length === 0) return;
    // A crashed worker never delivered help, so its reservation is returned.
    // to_regclass keeps recovery working on a database that predates the ledger.
    const hasLedger = (await c.query("SELECT to_regclass('assist_ledger') IS NOT NULL AS ok")).rows[0]?.ok;
    if (!hasLedger) return;
    for (const row of stale.rows) {
      const charge = (await c.query(
        `SELECT scope_kind,scope_id,credits FROM assist_ledger
         WHERE run_id=$1 AND attempt=$2 AND action IN ('hint','explain','solution','generate') AND credits>0
         ORDER BY created_at DESC LIMIT 1`,
        [row.id, row.attempt],
      )).rows[0];
      if (!charge) continue;
      await c.query(
        `INSERT INTO assist_ledger (id,scope_kind,scope_id,run_id,attempt,action,credits,metadata)
         VALUES ($1,$2,$3,$4,$5,'refund',$6,$7) ON CONFLICT DO NOTHING`,
        [uid(), charge.scope_kind, charge.scope_id, row.id, row.attempt, -charge.credits, JSON.stringify({ reason: "interrupted" })],
      );
    }
  });
}
function formatRunRow(r: Record<string, any>, events: Array<Record<string, any>>) {
  return {
    id: r.id, projectId: r.project_id, status: r.status, createdAt: r.created_at.toISOString(), error: r.error,
    attempt: r.attempt, simulated: r.simulated,
    events: events.map(e => ({
      id: e.id, step: e.step, label: e.label, status: e.status,
      startedAt: e.started_at.toISOString(), endedAt: e.ended_at?.toISOString() ?? null,
      durationMs: e.duration_ms, summary: e.summary, attempt: e.attempt,
      details: e.details ?? null,
    })),
  };
}
export async function runView(runId: string) {
  const r = (await query("SELECT * FROM runs WHERE id=$1", [runId])).rows[0];
  if (!r) throw new HttpError(404, "Run not found.");
  const { rows: events } = await query("SELECT * FROM run_events WHERE run_id=$1 ORDER BY started_at,id", [runId]);
  return GetRunResponse.parse(formatRunRow(r, events));
}
export async function projectList(owner: ProjectOwner) {
  const access = owner.kind === "guest"
    ? "p.guest_id=$1"
    : `(p.user_id=$1 OR EXISTS (
         SELECT 1 FROM workspace_members wm
         WHERE wm.workspace_id=p.workspace_id AND wm.user_id=$1
       ))`;
  const { rows } = await query(`SELECT p.*, w.name AS workspace_name, w.kind AS workspace_kind,
    (SELECT count(*)::int FROM tasks t JOIN milestones m ON t.milestone_id=m.id WHERE m.project_id=p.id) AS total_tasks,
    (SELECT count(*)::int FROM tasks t JOIN milestones m ON t.milestone_id=m.id WHERE m.project_id=p.id AND t.completed) AS completed_tasks
    FROM projects p LEFT JOIN workspaces w ON w.id=p.workspace_id
    WHERE ${access} ORDER BY p.created_at DESC`, [owner.id]);
  return ListProjectsResponse.parse(rows.map(p => ({
    id: p.id, title: decryptText(p.title), idea: decryptText(p.idea), language: p.language, level: p.level, createdAt: p.created_at.toISOString(),
    planSource: p.plan_source, totalTasks: p.total_tasks, completedTasks: p.completed_tasks,
    aiProvider: p.ai_provider ?? null,
    aiModel: p.ai_model ?? null,
    workspaceId: p.workspace_id ?? null,
    workspaceName: p.workspace_name ?? (p.user_id ? "Personal workspace" : null),
    workspaceKind: p.workspace_kind ?? (p.user_id ? "personal" : null),
  })));
}
export async function workspace(projectId: string, owner: ProjectOwner) {
  const access = owner.kind === "guest"
    ? "p.guest_id=$2"
    : `(p.user_id=$2 OR EXISTS (
         SELECT 1 FROM workspace_members wm
         WHERE wm.workspace_id=p.workspace_id AND wm.user_id=$2
       ))`;
  const projectRow = (await query(
    `SELECT p.*, w.name AS workspace_name, w.kind AS workspace_kind
     FROM projects p LEFT JOIN workspaces w ON w.id=p.workspace_id
     WHERE p.id=$1 AND ${access}`,
    [projectId, owner.id],
  )).rows[0];
  if (!projectRow) throw new HttpError(404, "Project not found in this session.");
  await recoverInterrupted(projectId);
  const [
    { rows: ms },
    { rows: ts },
    draftRes,
    fileRes,
    { rows: messages },
    { rows: runRows },
  ] = await Promise.all([
    query("SELECT * FROM milestones WHERE project_id=$1 ORDER BY position", [projectId]),
    query("SELECT t.* FROM tasks t JOIN milestones m ON m.id=t.milestone_id WHERE m.project_id=$1 ORDER BY t.position", [projectId]),
    query("SELECT * FROM drafts WHERE project_id=$1", [projectId]),
    query("SELECT id,path,language,content,updated_at FROM project_files WHERE project_id=$1 ORDER BY path", [projectId]),
    query("SELECT * FROM tutor_messages WHERE project_id=$1 ORDER BY created_at,id", [projectId]),
    query("SELECT * FROM runs WHERE project_id=$1 ORDER BY created_at DESC LIMIT 20", [projectId]),
  ]);
  const draft = draftRes.rows[0];
  let fileRows = fileRes.rows;
  // Projects created before multi-file storage hold their code only in the
  // legacy draft row. Seed one file on first read so the editor and the tutor
  // file map always have something real to work with.
  if (fileRows.length === 0 && draft) {
    const starter = starterFile(projectRow.language);
    await query(
      "INSERT INTO project_files (id,project_id,path,language,content) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (project_id,path) DO NOTHING",
      [uid(), projectId, starter.path, languageFromPath(starter.path), draft.code ?? ""],
    );
    fileRows = (await query(
      "SELECT id,path,language,content,updated_at FROM project_files WHERE project_id=$1 ORDER BY path",
      [projectId],
    )).rows;
  }
  const runIds = runRows.map(r => r.id as string);
  const eventsByRun = new Map<string, Array<Record<string, any>>>();
  if (runIds.length > 0) {
    const { rows: allEvents } = await query(
      "SELECT * FROM run_events WHERE run_id = ANY($1::text[]) ORDER BY started_at, id",
      [runIds],
    );
    for (const e of allEvents) {
      const rid = e.run_id as string;
      let list = eventsByRun.get(rid);
      if (!list) { list = []; eventsByRun.set(rid, list); }
      list.push(e);
    }
  }
  const project = {
    id: projectRow.id,
    title: decryptText(projectRow.title),
    idea: decryptText(projectRow.idea),
    language: projectRow.language,
    level: projectRow.level,
    createdAt: projectRow.created_at.toISOString(),
    planSource: projectRow.plan_source,
    totalTasks: ts.length,
    completedTasks: ts.filter(t => t.completed).length,
    aiProvider: projectRow.ai_provider ?? null,
    aiModel: projectRow.ai_model ?? null,
    workspaceId: projectRow.workspace_id ?? null,
    workspaceName: projectRow.workspace_name ?? (projectRow.user_id ? "Personal workspace" : null),
    workspaceKind: projectRow.workspace_kind ?? (projectRow.user_id ? "personal" : null),
  };
  const plainFiles = fileRows.map(f => ({
    id: f.id as string,
    path: f.path as string,
    language: f.language as string,
    content: decryptText(f.content as string),
    updatedAt: (f.updated_at as Date).toISOString(),
  }));
  const files = plainFiles.map(f => ({
    id: f.id,
    path: f.path,
    language: f.language,
    size: Buffer.byteLength(f.content, "utf8"),
    updatedAt: f.updatedAt,
  }));
  const fileMap = buildFileMap(plainFiles);
  return GetWorkspaceResponse.parse({
    project,
    milestones: ms.map(m => ({ id: m.id, title: m.title, tasks: ts.filter(t => t.milestone_id === m.id).map(t => ({
      id: t.id, title: t.title, description: t.description, completed: t.completed, concepts: t.concepts,
    })) })),
    draft: { code: decryptText(draft.code), question: decryptText(draft.question), updatedAt: draft.updated_at.toISOString() },
    files,
    fileMap,
    messages: messages.map(m => {
      const guidance = m.guidance ? decryptJson(m.guidance) : null;
      return { id: m.id, role: m.role, content: decryptText(m.content), createdAt: m.created_at.toISOString(), runId: m.run_id, ...(guidance ? { guidance } : {}) };
    }),
    runs: runRows.map(r => formatRunRow(r, eventsByRun.get(r.id) ?? [])),
  });
}
