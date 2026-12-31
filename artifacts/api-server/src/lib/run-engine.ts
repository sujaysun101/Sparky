import { EventEmitter } from "node:events";
import { generateJsonWithUsage, guidanceSchema, ProviderFailure } from "./ai";
import { query, transaction, uid } from "./store";
import { logger } from "./logger";
import { decryptText, encryptJson, encryptText } from "./crypto";
import { recordActivity } from "./site-controls";
import { buildTutorContext } from "./file-map";
import { enforceGuidanceCaps, isAssistMode } from "./assist-policy";
import { refundAssist } from "./assist";
import { openAssistedDebt } from "./provenance-db";

export const workerId = uid();
export const runEmitter = new EventEmitter();
runEmitter.setMaxListeners(0);

export function notifyRun(runId: string) {
  runEmitter.emit(`run:${runId}`);
}

const active = new Set<string>();
const labels: Record<string, string> = {
  browser: "Learner's browser", validation: "Express validates request", database: "PostgreSQL saves message & loads context",
  ai: "Gemini generates guidance", response: "Validate & save AI response", display: "Browser displays response",
};
export async function event(runId: string, step: string, status: string, summary: string, attempt: number, details?: Record<string, unknown>) {
  const id = uid();
  await query("INSERT INTO run_events (id,run_id,step,label,status,started_at,summary,attempt,details) VALUES ($1,$2,$3,$4,$5,clock_timestamp(),$6,$7,$8)",
    [id, runId, step, labels[step] || step, status, summary, attempt, details ? JSON.stringify(details) : null]);
  notifyRun(runId);
  return id;
}
export async function finish(id: string, status: string, summary: string, details?: Record<string, unknown>) {
  const { rows } = details !== undefined
    ? await query("UPDATE run_events SET status=$2,ended_at=clock_timestamp(),duration_ms=GREATEST(0,EXTRACT(EPOCH FROM (clock_timestamp()-started_at))*1000)::integer,summary=$3,details=$4 WHERE id=$1 RETURNING run_id", [id, status, summary, JSON.stringify(details)])
    : await query("UPDATE run_events SET status=$2,ended_at=clock_timestamp(),duration_ms=GREATEST(0,EXTRACT(EPOCH FROM (clock_timestamp()-started_at))*1000)::integer,summary=$3 WHERE id=$1 RETURNING run_id", [id, status, summary]);
  const runId = rows[0]?.run_id as string | undefined;
  if (runId) notifyRun(runId);
}
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
export function launchRun(id: string, simulate: boolean) {
  if (active.has(id)) return;
  active.add(id);
  void processRun(id, simulate).finally(() => active.delete(id));
}
async function processRun(runId: string, simulate: boolean) {
  let stepId: string | undefined;
  let attempt = 1;
  try {
    const run = (await query("SELECT * FROM runs WHERE id=$1", [runId])).rows[0];
    attempt = run.attempt;
    const plainQuestion = decryptText(run.question);
    const plainCode = decryptText(run.code);
    stepId = await event(runId, "database", "running", "Loading only this learner's project, selected task and conversation.", attempt, {
      received: { runId, projectId: run.project_id, taskId: run.task_id ?? null },
    });
    const projectRow = (await query("SELECT title,idea,language,level,guest_id,created_by,user_id,ai_provider,ai_model FROM projects WHERE id=$1", [run.project_id])).rows[0];
    const project = projectRow ? {
      title: decryptText(projectRow.title),
      idea: decryptText(projectRow.idea),
      language: projectRow.language,
      level: projectRow.level,
    } : null;
    const actorKind = projectRow?.guest_id ? "guest" : "user";
    const actorRawId = projectRow?.guest_id ?? projectRow?.created_by ?? projectRow?.user_id ?? run.project_id;
    const task = run.task_id ? (await query("SELECT t.title,t.description,t.concepts FROM tasks t JOIN milestones m ON t.milestone_id=m.id WHERE t.id=$1 AND m.project_id=$2", [run.task_id, run.project_id])).rows[0] : null;
    const { rows: fileRows } = await query("SELECT path,language,content FROM project_files WHERE project_id=$1 ORDER BY path", [run.project_id]);
    const tutorContext = buildTutorContext(
      fileRows.map(f => ({ path: f.path, content: decryptText(f.content), language: f.language })),
      run.open_path ?? null,
    );
    const historyRows = (await query("SELECT role,content FROM tutor_messages WHERE project_id=$1 AND run_id<>$2 ORDER BY created_at DESC LIMIT 8", [run.project_id, runId])).rows.reverse();
    const history = historyRows.map(h => ({ role: h.role, content: decryptText(h.content) }));
    await finish(stepId, "completed", "Learner message is safely stored. Project file map, direct imports and recent conversation loaded.", {
      received: { runId, projectId: run.project_id, taskId: run.task_id ?? null, openPath: run.open_path ?? null },
      sent: { projectTitle: project?.title, language: project?.language, level: project?.level, taskTitle: task?.title ?? null, historyMessages: history.length, projectFiles: fileRows.length, contextFiles: tutorContext.directImports.length },
    });
    let output: unknown;
    let aiUsage: { model: string; inputTokens: number; outputTokens: number; totalTokens: number; costUsd: number } | undefined;
    const providerId = projectRow?.ai_provider ?? null;
    const modelId = projectRow?.ai_model ?? null;
    for (let providerAttempt = 0; providerAttempt < 3; providerAttempt++) {
      const aiInputSummary = { mode: run.mode, language: project?.language, level: project?.level, question: plainQuestion, openPath: tutorContext.openFilePath, filesInMap: tutorContext.fileMap.length, directImports: tutorContext.directImports.map(f => f.path), codeChars: plainCode.length, historyMessages: history.length };
      stepId = await event(runId, "ai", "running", simulate ? "Controlled demo: intentionally failing the AI step before any external request." : `Requesting contextual guidance from ${providerId ?? "gemini"}.`, attempt, {
        received: aiInputSummary,
      });
      try {
        if (simulate) throw new ProviderFailure("Simulated AI failure (demo). No provider request was sent. Retry this run to make a real AI request.");
        const result = await generateJsonWithUsage(
          `You are Sparky, a patient, encouraging coding and CS tutor. Use the supplied project and current task as context.
          The input includes fileMap (every file with its imports, exports and one-line summary) and directImports
          (full text of the files the learner's open file imports). The code field is the learner's current editor buffer
          and openPath is the file it belongs to. Refer to files by path when discussing project structure. Prefer the
          smallest next step that helps the learner reason for themselves.
          Mode hint: give one concise Socratic hint, a useful next step, and NO complete solution or complete code.
          Mode explain: explain simply using the learner's project, and NO complete solution.
          Mode solution: the learner explicitly requests a solution; you may provide a complete solution with explanation.
          Mode generate: the learner has written their own attempt and wants a small piece of code. Return at most 15 lines or one function in codeExample, plus one line in explanation saying what it does and why. Never write a whole file.
          Never claim to have run code. Mention relevant safety considerations. Return JSON with fields explanation:string,
          nextStep:string, codeExample?:string (only if mode solution or generate), concepts:string[], commonMistakes:string[],
          nextTopicsToLearn:string[], encouragement:string. Keep the explanation focused and the guidance friendly.`,
          { project, task, history, question: plainQuestion, code: plainCode, mode: run.mode, openPath: tutorContext.openFilePath, fileMap: tutorContext.fileMap, directImports: tutorContext.directImports, contextNote: tutorContext.note, omittedFiles: tutorContext.omittedFiles },
          { providerId: projectRow?.ai_provider ?? null, modelId: projectRow?.ai_model ?? null },
        );
        output = result.data;
        aiUsage = result.usage;
        await finish(stepId, "completed", `Tutor AI (${modelId ?? providerId ?? "default"}) returned a response. Its content must be validated before use.`, {
          ...aiUsage,
          received: aiInputSummary,
          sent: output,
        });
        break;
      } catch (err) {
        const failure = err instanceof ProviderFailure ? err : new ProviderFailure("The AI request failed. Retry this run.");
        await finish(stepId, failure.retryable && providerAttempt < 2 ? "retrying" : "failed", failure.message, {
          received: aiInputSummary,
          sent: { error: failure.message },
        });
        if (!failure.retryable || providerAttempt === 2) throw failure;
        const backoffId = await event(runId, "ai", "retrying", `Transient provider failure; retry ${providerAttempt + 1} of 2 after bounded backoff.`, attempt);
        await sleep(1000 * 2 ** providerAttempt);
        await finish(backoffId, "completed", "Backoff finished. Retrying the provider request.");
      }
    }
    stepId = await event(runId, "response", "running", "Checking AI response structure and limits before saving.", attempt, {
      received: output && typeof output === "object" ? { keys: Object.keys(output as Record<string, unknown>), mode: run.mode } : { type: typeof output },
    });
    const parsed = guidanceSchema.safeParse(output);
    if (!parsed.success) throw new ProviderFailure("The AI response did not match the required format. Nothing was displayed as valid guidance. Retry this run.");
    // Server-side post-check. The model is never trusted to respect caps.
    const policy = enforceGuidanceCaps(parsed.data, isAssistMode(run.mode) ? run.mode : "hint");
    const guidance = policy.guidance;
    await transaction(async c => {
      await c.query("INSERT INTO tutor_messages (id,project_id,run_id,role,content,guidance) VALUES ($1,$2,$3,'assistant',$4,$5) ON CONFLICT (run_id,role) DO NOTHING",
        [uid(), run.project_id, runId, encryptText(guidance.explanation), JSON.stringify(encryptJson(guidance))]);
      // Revealed code creates review debt in the same commit that delivers it.
      if ((run.mode === "solution" || run.mode === "generate") && guidance.codeExample) {
        await openAssistedDebt(c, {
          scope: { kind: actorKind === "guest" ? "guest" : "user", id: actorRawId },
          projectId: run.project_id,
          runId,
          taskId: run.task_id ?? null,
          reason: run.mode === "solution" ? "solution_reveal" : "generated_code",
        });
      }
      await c.query("UPDATE run_events SET status='completed',ended_at=clock_timestamp(),duration_ms=GREATEST(0,EXTRACT(EPOCH FROM(clock_timestamp()-started_at))*1000)::integer,summary='Response schema validated and one assistant message committed to PostgreSQL.',details=$2 WHERE id=$1", [stepId, JSON.stringify({
        received: { keys: Object.keys(guidance), mode: run.mode, policyViolations: policy.violations },
        sent: { savedRole: "assistant", concepts: guidance.concepts, hasCodeExample: Boolean(guidance.codeExample) },
      })]);
      await c.query("UPDATE runs SET status='completed',error=NULL,updated_at=now() WHERE id=$1", [runId]);
    });
    notifyRun(runId);
    await recordActivity({
      actorKind,
      actorRawId,
      eventType: "run.completed",
      status: "ok",
      metadata: {
        mode: run.mode,
        language: project?.language ?? null,
        totalTokens: aiUsage?.totalTokens ?? 0,
        costUsd: aiUsage?.costUsd ?? 0,
      },
    });
  } catch (err) {
    const message = err instanceof ProviderFailure ? err.message : "The request could not be saved. Your original message and code are retained. Retry this run.";
    try {
      await transaction(async c => {
        if (stepId) await c.query("UPDATE run_events SET status='failed',ended_at=clock_timestamp(),duration_ms=GREATEST(0,EXTRACT(EPOCH FROM(clock_timestamp()-started_at))*1000)::integer,summary=$2 WHERE id=$1 AND status IN ('running','retrying')", [stepId, message]);
        await c.query("UPDATE runs SET status='failed',error=$2,updated_at=now() WHERE id=$1", [runId, message]);
      });
      notifyRun(runId);
    } catch {
      logger.error({ runId, category: "database_unavailable" }, "Unable to persist terminal run state; stale-run recovery will mark it interrupted");
    }
    // A failed attempt did not deliver help, so its reservation is returned.
    await refundAssist(runId, attempt);
    await recordActivity({
      actorKind: "system",
      actorRawId: runId,
      eventType: "run.failed",
      status: "error",
      metadata: { attempt, category: err instanceof ProviderFailure ? "provider_failure" : "save_failure" },
    });
    logger.warn({ runId, attempt, category: err instanceof ProviderFailure ? "provider_failure" : "save_failure" }, "Tutor run failed");
  }
}
