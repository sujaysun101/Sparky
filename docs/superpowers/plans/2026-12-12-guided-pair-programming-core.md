# Guided Pair-Programming Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add scoped AI coding actions with persisted, reviewable patch proposals, safe partial acceptance, fresh learner-attempt enforcement, explain-back evidence, and per-member autonomy for personal, guest, and team projects.

**Architecture:** Reuse the existing run reservation, worker, credit, tracing, and encrypted project-file lifecycle. AI returns small exact before/after edits; a deterministic server patch compiler validates and applies them. New actor-attributed run, provenance, baseline, proposal, autonomy, and explain-back records keep team members' learning evidence separate.

**Tech Stack:** TypeScript, Node.js 24, Express 5, PostgreSQL, Drizzle schema plus reviewed SQL migrations, Zod/OpenAPI/Orval, React, Monaco, React Query, node:test.

**Spec:** `docs/superpowers/specs/2026-12-12-guided-ai-pair-programmer-design.md`

## Global Constraints

- Never execute learner code on the application server.
- Phase 1 patches modify existing files only; create, delete, and rename are rejected.
- AI cannot modify a file before explicit creator acceptance.
- Only the proposal creator can review, apply, undo, or answer its explain-back prompt; project membership grants read access only.
- Every new code-producing request requires at least 12 new learner-written non-whitespace characters since that learner's last reveal or accepted patch, plus a changed current content hash.
- Manual run retry reuses the original attempt baseline; it does not demand another fresh delta.
- Guide and Review reject code-producing patch/solution/generate actions; Pair is the default and the only level that accepts generated patches.
- Explain-back is required after accepted AI code, is stored per member, and does not change `tasks.completed` or block navigation.
- Accepted AI content is attributed to AI. Rejected proposals and zero-content undo events do not inflate learner or AI counters.
- Preserve existing attempt, output-cap, credit, refund, assisted-debt, and provenance behavior for legacy tutor runs.
- Do not double-charge, double-apply, open duplicate review debt, or overwrite newer file content on retry.
- Keep curated sample behavior distinct from live AI. Never claim provider success, test success, or runtime success without evidence.
- Sensitive base/proposed content and explanations follow the existing `encryptText`/`encryptJson` conventions.
- Generated OpenAPI clients and Zod schemas come from `pnpm --filter @workspace/api-spec run codegen`; do not hand-edit generated files.
- This plan does not implement Phase 2 debugging/evidence UI, Phase 3 runtime execution, Delegate, GitHub PRs, multiplayer, LMS, or payments.

## Review Focus

1. **Unsaved or newer editor content:** a proposal whose base hash no longer matches the saved file must return 409 and leave the file unchanged. Covered by Task 7 Step 1 and Task 10 Step 4.
2. **Cross-member learning leakage:** member B cannot use member A's typed delta, autonomy, proposal, reveal, debt, or explain-back as their own. Covered by Task 4 Step 1, Task 5 Step 1, Task 6 Step 1, and Task 8 Step 1.
3. **Malformed provider edits:** ambiguous, overlapping, oversized, empty-before, wrong-path, or non-modification edits are rejected without persisting a proposal. Covered by Task 1 Step 1 and Task 6 Step 1.
4. **AI-only work masquerading as a fresh attempt:** accepted/revealed AI content cannot satisfy the next new request's 12-character learner delta. Covered by Task 4 Step 1 and Task 6 Step 1.
5. **Duplicate side effects:** repeated review/apply/undo requests cannot double-write, inflate provenance, create duplicate receipts/debt, or restore over newer edits. Covered by Task 7 Step 1.

---

### Task 0: Establish Baseline and Provider Readiness Evidence

**Files:**
- Create: `docs/superpowers/evidence/2026-12-12-pair-core-baseline.md`

**Interfaces:**
- Consumes: existing test/build/live-provider commands.
- Produces: an honest baseline note used by Task 11; no product interface.

- [ ] **Step 1: Run the existing deterministic checks**

Run: `pnpm run typecheck` and `cd artifacts/api-server && node --test tests/*.test.mjs`
Expected: record actual pass/fail counts; do not assume the previous session's results.

- [ ] **Step 2: Exercise live-provider readiness where credentials permit**

Run: `cd artifacts/api-server && RUN_LIVE_AI=1 node --test tests/acceptance.test.mjs`
Expected: record the exact result. If the configured providers remain spend-capped or inactive, record provider-unavailable rather than treating fixture tests as live success.

- [ ] **Step 3: Write the baseline note and commit**

Include commands, timestamps, pass/fail output, provider status, and the rule that later UI evidence must be labeled live or fixture-backed.

```bash
git add docs/superpowers/evidence/2026-12-12-pair-core-baseline.md
git commit -m "test: record pair-programming baseline readiness"
```

### Task 1: Deterministic Patch Compiler

**Files:**
- Create: `artifacts/api-server/src/lib/pair-patch.ts`
- Test: `artifacts/api-server/tests/pair-patch.test.mjs`

**Interfaces:**
- Consumes: `normalizeProjectPath(path)` from `lib/file-map.ts` and `createHash` from `node:crypto`.
- Produces:
  - `hashContent(content: string): string`, SHA-256 over CRLF-normalized UTF-8 content.
  - `PatchValidationError extends Error`.
  - `PatchEditInput = { before: string; after: string }`.
  - `patchOutputSchema`, validating `{ path, edits, rationale, concepts, risks, checks, explainBack: { question, expectedPoints } }`.
  - `CompiledHunk = PatchEditInput & { position: number; startOffset: number; endOffset: number; startLine: number; changedLines: number }`, where `position` is the zero-based index used by every later review decision.
  - `compilePatch(baseContent: string, edits: PatchEditInput[]): { hunks: CompiledHunk[]; proposedContent: string; changedLines: number }`.
  - `applyCompiledHunks(baseContent: string, hunks: CompiledHunk[], acceptedPositions: number[]): string`.

Exact caps: 1 target file, 1-3 hunks, nonempty `before` of at most 4,000 characters, `after` of at most 4,000 characters, at most 15 changed nonblank lines total, base content at most 100,000 characters. Each `before` must occur exactly once. Hunks may not overlap. Insertions are expressed by replacing an existing nonempty snippet with that snippet plus new content.

- [ ] **Step 1: Write failing compiler tests**

```js
test("compiles unique edits and applies only accepted hunks", () => {
  const base = "const a = 1;\nconst b = 2;\nconst c = 3;\n";
  const { hunks, proposedContent } = compilePatch(base, [
    { before: "const a = 1;", after: "const a = 10;" },
    { before: "const c = 3;", after: "const c = 30;\nconsole.log(c);" },
  ]);
  assert.equal(hunks.length, 2);
  assert.equal(hunks[0].startLine, 1);
  assert.equal(applyCompiledHunks(base, hunks, [1]), "const a = 1;\nconst b = 2;\nconst c = 30;\nconsole.log(c);\n");
  assert.match(proposedContent, /const a = 10;/);
});

test("rejects ambiguous, overlapping, empty-before, and over-cap edits", () => {
  assert.throws(() => compilePatch("x\nx\n", [{ before: "x", after: "y" }]), PatchValidationError);
  assert.throws(() => compilePatch("abc", [{ before: "", after: "x" }]), PatchValidationError);
  assert.throws(() => compilePatch("abcdef", [{ before: "abc", after: "x" }, { before: "cde", after: "y" }]), PatchValidationError);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd artifacts/api-server && node --test tests/pair-patch.test.mjs`
Expected: FAIL because `pair-patch.ts` does not exist.

- [ ] **Step 3: Implement the compiler**

Use exact string offsets, not AI line numbers. Compile from the original base, sort accepted replacements by descending `startOffset`, and reject any accepted position not present in the compiled set. `changedLines` counts added or removed nonblank lines, not unchanged context.

- [ ] **Step 4: Run compiler and existing tests**

Run: `cd artifacts/api-server && node --test tests/pair-patch.test.mjs tests/provenance.test.mjs tests/file-map.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add artifacts/api-server/src/lib/pair-patch.ts artifacts/api-server/tests/pair-patch.test.mjs
git commit -m "feat: add deterministic AI patch compiler"
```

### Task 2: Pair-Programmer Persistence and Migration

**Files:**
- Modify: `lib/db/src/schema/sparky.ts`
- Modify: `lib/db/src/schema/workspaces.ts`
- Modify: `lib/db/src/schema/index.ts` only if the new tables are not already exported through `sparky.ts`
- Create: `lib/db/drizzle/0001_guided_pair_programmer.sql`

**Interfaces:**
- Consumes: existing `projects`, `runs`, `project_files`, `app_users`, and actor scope values `guest|user`.
- Produces these persisted contracts used by Tasks 4-8:
  - `runs.actor_kind`, `runs.actor_id`, `runs.kind` (`tutor|patch|review`, default `tutor`), and `runs.base_hash`.
  - `app_users.default_autonomy` (`guide|pair|review`, default `pair`).
  - `project_autonomy(project_id, actor_kind, actor_id, level, updated_at)` with actor-scoped primary key.
  - `provenance_events` with actor, task/path, operation, counters, content hash, run/proposal IDs, idempotency key, and timestamp.
  - `pair_attempt_baselines` keyed by `(project_id, actor_kind, actor_id, task_id, path)`, storing `content_hash` and `learner_chars_at_baseline`.
  - `patch_proposals` keyed by UUID with unique `run_id`, creator, task/path, encrypted base/proposed content, rationale/concepts/risks/checks, status, base/applied hashes, and timestamps.
  - `patch_hunks` keyed by `(proposal_id, position)`, storing offsets, encrypted before/after, decision, and changed-line count.
  - `explain_backs` with unique `proposal_id`, creator, task, encrypted question/expected points/response, and response timestamp.
  - `patch_action_receipts` with unique `(proposal_id, action, idempotency_key)`, request hash, and encrypted response.
  - Unique partial provenance indexes on `(proposal_id, operation)` for `patch_apply` and `patch_undo`, preventing duplicate counter events even when different idempotency keys are retried.

Statuses: proposal `proposed|applied|rejected|undone|expired`; hunk decision `pending|accepted|rejected`; provenance operation `save|import|patch_apply|patch_undo|reveal`.

- [ ] **Step 1: Write the migration contract test fixture**

Create a disposable local database checklist asserting all columns, actor-scoped unique keys, the four run/mode/autonomy CHECKs, and unique `(proposal_id, action, idempotency_key)`. Include a legacy run backfill case: guest runs use `projects.guest_id`; user runs use `projects.created_by` then `projects.user_id`; unknown legacy actors remain nullable.

- [ ] **Step 2: Apply schema changes to a disposable database and verify the contract**

Run: `pnpm --filter @workspace/db run push` with `DATABASE_URL` pointed only at the disposable database, then inspect with `psql \d+ runs`, `\d+ patch_proposals`, `\d+ patch_hunks`, and `\d+ provenance_events`.
Expected: all constraints exist; no production data is touched.

- [ ] **Step 3: Implement the reviewed SQL migration**

Include additive DDL, legacy actor backfill, and non-null enforcement only for newly inserted application rows. Do not add general startup DDL. Ensure patch/provenance content columns are compatible with the existing encrypted-text convention.

- [ ] **Step 4: Verify rollback-safe migration behavior on the disposable database**

Run the migration twice in separate fresh databases and confirm one successful application plus one expected already-applied rejection, not silent schema drift. Confirm foreign keys cascade with project/proposal deletion where specified and actor history is not reassigned to project creators.

- [ ] **Step 5: Commit**

```bash
git add lib/db/src/schema lib/db/drizzle/0001_guided_pair_programmer.sql
git commit -m "feat: add guided pair-programmer persistence"
```

### Task 3: OpenAPI Contract and Generated Clients

**Files:**
- Modify: `lib/api-spec/openapi.yaml`
- Regenerate: `lib/api-zod/src/generated/**`
- Regenerate: `lib/api-client-react/src/generated/**`

**Interfaces:**
- Consumes: persistence and pure compiler contracts from Tasks 1-2.
- Produces typed inputs/outputs and React Query hooks for:
  - `POST /projects/{projectId}/pair/baselines` with `{ taskId, path }`.
  - `GET|PUT /projects/{projectId}/pair/autonomy`; PUT body `{ level }`.
  - `PUT /account/pair-autonomy` with `{ level }`.
  - Existing `POST /projects/{projectId}/runs` extended by optional `kind`, `baseHash`, and `selection: { startLine, startColumn, endLine, endColumn, text }`.
  - `GET /projects/{projectId}/pair/proposals` and `GET /projects/{projectId}/pair/proposals/{proposalId}`.
  - `POST /projects/{projectId}/pair/proposals/{proposalId}/review` with `{ idempotencyKey, decisions: [{ position, decision }], apply }`.
  - `POST /projects/{projectId}/pair/proposals/{proposalId}/undo` with `{ idempotencyKey }`.
  - `POST /projects/{projectId}/pair/proposals/{proposalId}/explain-back` with `{ idempotencyKey, response }`.

Review/undo responses use `{ proposal: ProposalView, file: ProjectFileContent | null }`; rejected proposals and review-only saves return `file: null`. Apply/undo success returns the full authoritative file content, never metadata alone. Explain-back submission returns `{ proposal: ProposalView, explainBack: ExplainBackView }`.

`expectedPoints` is nullable/hidden until an explain-back response exists. Proposal reads expose `stale` while proposed and `undoStale` after application. Request idempotency keys are 16-128 characters. Explain-back responses are 1-4,000 characters.

- [ ] **Step 1: Add a generated-contract smoke test**

Test: import `ReviewPatchProposalBody` and `PatchProposal` from generated Zod, reject a missing idempotency key or an empty-before edit, and confirm a valid partial-review payload parses.

- [ ] **Step 2: Run the smoke test before contract generation**

Run: `cd artifacts/api-server && node --test tests/pair-contract.test.mjs`
Expected: FAIL because the schemas do not exist.

- [ ] **Step 3: Update OpenAPI and regenerate**

Run: `pnpm --filter @workspace/api-spec run codegen`
Expected: generation and `typecheck:libs` succeed; no generated file is manually patched afterward.

- [ ] **Step 4: Run the contract smoke test and inspect generated hooks**

Run: `cd artifacts/api-server && node --test tests/pair-contract.test.mjs`
Expected: PASS and generated React Query functions have the exact route names above.

- [ ] **Step 5: Commit**

```bash
git add lib/api-spec/openapi.yaml lib/api-zod/src/generated lib/api-client-react/src/generated artifacts/api-server/tests/pair-contract.test.mjs
git commit -m "feat: define guided pair-programmer API contract"
```

### Task 4: Actor-Attributed Provenance and Fresh-Attempt Baselines

**Files:**
- Create: `artifacts/api-server/src/lib/pair-attempt.ts`
- Create: `artifacts/api-server/src/lib/provenance-events.ts`
- Modify: `artifacts/api-server/src/lib/provenance-db.ts`
- Modify: `artifacts/api-server/src/routes/projects.ts`
- Create: `artifacts/api-server/src/routes/pair.ts`
- Modify: `artifacts/api-server/src/routes/index.ts`
- Test: `artifacts/api-server/tests/pair-attempt.test.mjs`
- Test: `artifacts/api-server/tests/pair-acceptance.test.mjs`

**Interfaces:**
- Consumes: `ActorScope = { kind: "guest" | "user"; id: string }`, `attributeDelta`, generated baseline contracts, and Task 2 tables.
- Produces:
  - `MIN_FRESH_ATTEMPT_CHARS = 12`.
  - `freshAttemptDecision({ baselineHash, currentHash, baselineUserChars, currentUserChars }): { ok: boolean; addedChars: number; message: string }`.
  - `recordActorDelta(client, input): Promise<ProvenanceDelta>` for save/import/reveal/patch operations.
  - `learnerChars(client, projectId, actor): Promise<number>`, summing actor event counters.
  - `ensureAttemptBaseline(client, { projectId, actor, taskId, path, currentContent }): Promise<Baseline>`.
  - `assertFreshAttempt(client, sameIdentity): Promise<AttemptGate>`.
  - `refreshAttemptBaseline(client, sameIdentity): Promise<void>`.

Every new run persists `req.owner.kind/id` into `runs.actor_kind/actor_id`. `recordActorDelta` keeps the existing project aggregate but adds the actor event. Patch application requires the actor event insert to succeed; legacy saves retain current fail-open behavior. Missing baselines initialize to the current file and current actor counter, so legacy projects require a fresh edit rather than granting a retroactive unlock.

- [ ] **Step 1: Write failing pure and two-member acceptance tests**

```js
test("AI content and another member's typing do not unlock a fresh request", () => {
  assert.equal(freshAttemptDecision({ baselineHash: "a", currentHash: "b", baselineUserChars: 100, currentUserChars: 110 }).ok, false);
  assert.equal(freshAttemptDecision({ baselineHash: "a", currentHash: "b", baselineUserChars: 100, currentUserChars: 112 }).ok, true);
  assert.equal(freshAttemptDecision({ baselineHash: "a", currentHash: "a", baselineUserChars: 100, currentUserChars: 120 }).ok, false);
});

test("member B cannot reuse member A's delta or baseline", async () => {
  const a = await seedTeamProjectWithMembers();
  await saveAs(a.memberA, "const learnerA = 123456789012;");
  const denied = await requestAs(a.memberB, "POST", `/projects/${a.projectId}/pair/baselines`, { taskId: a.taskId, path: "main.ts" });
  assert.equal(denied.body.baseline.learnerCharsAtBaseline, 0);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd artifacts/api-server && node --test tests/pair-attempt.test.mjs tests/pair-acceptance.test.mjs`
Expected: FAIL on missing functions/routes/columns.

- [ ] **Step 3: Implement actor events and baseline lifecycle**

Wire file save/import/reveal paths to actor events without changing aggregate counters. `ensureAttemptBaseline` is insert-if-missing and never resets an existing baseline. `refreshAttemptBaseline` stores the current hash and actor counter after reveal/apply. `assertFreshAttempt` uses Task 1 `hashContent` and the pure decision above.

- [ ] **Step 4: Run targeted tests and existing provenance tests**

Run: `cd artifacts/api-server && node --test tests/pair-attempt.test.mjs tests/pair-acceptance.test.mjs tests/provenance.test.mjs`
Expected: PASS, including unchanged legacy aggregate behavior.

- [ ] **Step 5: Commit**

```bash
git add artifacts/api-server/src/lib/pair-attempt.ts artifacts/api-server/src/lib/provenance-events.ts artifacts/api-server/src/lib/provenance-db.ts artifacts/api-server/src/routes/projects.ts artifacts/api-server/src/routes/pair.ts artifacts/api-server/src/routes/index.ts artifacts/api-server/tests/pair-attempt.test.mjs artifacts/api-server/tests/pair-acceptance.test.mjs
git commit -m "feat: track actor attempts and provenance"
```

### Task 5: Per-Member Autonomy Policy and Routes

**Files:**
- Create: `artifacts/api-server/src/lib/pair-autonomy.ts`
- Modify: `artifacts/api-server/src/routes/pair.ts`
- Modify: `artifacts/api-server/src/routes/accounts.ts`
- Modify: `artifacts/api-server/src/routes/projects.ts`
- Test: `artifacts/api-server/tests/pair-autonomy.test.mjs`
- Test: `artifacts/api-server/tests/pair-acceptance.test.mjs`

**Interfaces:**
- Consumes: Task 2 `project_autonomy`/`app_users.default_autonomy` and generated contracts.
- Produces:
  - `AutonomyLevel = "guide" | "pair" | "review"`.
  - `evaluateAutonomy(level, kind: "tutor" | "patch" | "review", mode: AssistMode): { allowed: boolean; message: string }`.
  - `getProjectAutonomy(client, projectId, actor): Promise<AutonomyLevel>`.
  - `setProjectAutonomy(client, projectId, actor, level): Promise<AutonomyLevel>`.

Project settings override account defaults; missing rows default to `pair`. Guide/Review reject patch/solution/generate before run insertion or credit reservation. Hint/explain/review remain available. A member's setting never applies to another member.

- [ ] **Step 1: Write failing policy and authorization tests**

```js
test("autonomy gates code production before charging", async () => {
  assert.equal(evaluateAutonomy("guide", "patch", "generate").allowed, false);
  assert.equal(evaluateAutonomy("review", "tutor", "solution").allowed, false);
  assert.equal(evaluateAutonomy("pair", "patch", "generate").allowed, true);
  const denied = await requestAs(memberB, "POST", `/projects/${projectId}/runs`, patchInput({ idempotencyKey: "guide-denied-0001" }));
  assert.equal(denied.status, 403);
  assert.equal(await countRuns(projectId, "guide-denied-0001"), 0);
  assert.equal(await ledgerDebitsForRun("guide-denied-0001"), 0);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd artifacts/api-server && node --test tests/pair-autonomy.test.mjs tests/pair-acceptance.test.mjs`
Expected: FAIL because autonomy is not enforced.

- [ ] **Step 3: Implement policy and routes**

Use `ownedProject` for access plus actor identity for settings. `PUT /account/pair-autonomy` is user-only; guests receive 401 and can still set their own project level. Add the enforcement before the existing run transaction.

- [ ] **Step 4: Run targeted and role/policy tests**

Run: `cd artifacts/api-server && node --test tests/pair-autonomy.test.mjs tests/pair-acceptance.test.mjs tests/roles.test.mjs tests/assist-policy.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add artifacts/api-server/src/lib/pair-autonomy.ts artifacts/api-server/src/routes/pair.ts artifacts/api-server/src/routes/accounts.ts artifacts/api-server/src/routes/projects.ts artifacts/api-server/tests/pair-autonomy.test.mjs artifacts/api-server/tests/pair-acceptance.test.mjs
git commit -m "feat: enforce per-member AI autonomy"
```

### Task 6: Patch Run Enqueue and Worker Persistence

**Files:**
- Modify: `artifacts/api-server/src/routes/projects.ts`
- Modify: `artifacts/api-server/src/lib/run-engine.ts`
- Create: `artifacts/api-server/src/lib/pair-run.ts`
- Test: `artifacts/api-server/tests/pair-run.test.mjs`
- Test: `artifacts/api-server/tests/pair-acceptance.test.mjs`

**Interfaces:**
- Consumes: compiler, autonomy, fresh-attempt, generated run contract, and existing `reserveAssist`, `launchRun`, `recordActivity`, `openAssistedDebt`.
- Produces:
  - `buildPatchPrompt(input): string`.
  - `persistPatchRunResult(client, { run, project, actor, output, usage }): Promise<{ proposalId: string }>`.
  - Patch proposal read mapping that masks `expectedPoints` until explain-back completion.

At enqueue for `kind=patch`: require `openPath`, `baseHash`, Pair autonomy, a fresh attempt, and a saved target file whose current hash equals `baseHash` and `hashContent(input.code)`. Persist actor and base hash on the run, then use existing generate charging/reservation. Return 409 `SAVE_REQUIRED` for unsaved editor drift.

The worker validates `patchOutputSchema`, requires the returned path to equal `run.open_path`, compiles against decrypted `run.code`, and transactionally writes proposal, hunks, explain-back shell, reveal event/baseline, reveal debt once, response event, and completed run. It does not create a normal tutor assistant message or modify `project_files`.

- [ ] **Step 1: Write failing worker and enqueue tests**

```js
test("patch output cannot target another file or mutate before review", async () => {
  const seeded = await seedSavedPairRun();
  await assert.rejects(() => persistPatchRunResult(seeded.client, { ...seeded, output: validPatch({ path: "../outside.ts" }) }), PatchValidationError);
  assert.equal(await readPlainFile(seeded.projectId, "main.ts"), seeded.baseContent);
  assert.equal(await countProposals(seeded.runId), 0);
});

test("new patch requests require fresh work but retry retains the original baseline", async () => {
  const first = await enqueuePatchAfterRevealWithoutNewTyping();
  assert.equal(first.status, 409);
  const retry = await retryExistingFailedPatchRun();
  assert.notEqual(retry.status, 409);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd artifacts/api-server && node --test tests/pair-run.test.mjs tests/pair-acceptance.test.mjs`
Expected: FAIL because patch runs/proposals are not implemented.

- [ ] **Step 3: Implement enqueue and worker branch**

Keep legacy tutor behavior unchanged. Use `run.actor_kind/actor_id`, falling back to legacy project-derived identity only for old rows. Redact raw patch `before`/`after` content from run-event details; store counts, paths, hashes, and proposal ID instead of expanding plaintext trace exposure.

- [ ] **Step 4: Run targeted and existing run tests**

Run: `cd artifacts/api-server && node --test tests/pair-run.test.mjs tests/pair-acceptance.test.mjs tests/assist-policy.test.mjs tests/provenance.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add artifacts/api-server/src/routes/projects.ts artifacts/api-server/src/lib/run-engine.ts artifacts/api-server/src/lib/pair-run.ts artifacts/api-server/tests/pair-run.test.mjs artifacts/api-server/tests/pair-acceptance.test.mjs
git commit -m "feat: generate persisted AI patch proposals"
```

### Task 7: Review, Apply, Reject, and Undo Proposals

**Files:**
- Modify: `artifacts/api-server/src/routes/pair.ts`
- Create: `artifacts/api-server/src/lib/pair-review.ts`
- Test: `artifacts/api-server/tests/pair-review.test.mjs`
- Test: `artifacts/api-server/tests/pair-acceptance.test.mjs`

**Interfaces:**
- Consumes: `applyCompiledHunks`, actor events/baselines, and Task 2 receipts/proposal tables.
- Produces:
  - `ProposalReviewResult = { proposal: ProposalView; file: ProjectFileContent | null }`.
  - `reviewProposal(client, { proposalId, actor, decisions, apply, idempotencyKey }): Promise<ProposalReviewResult>`.
  - `undoProposal(client, { proposalId, actor, idempotencyKey }): Promise<ProposalReviewResult>`.

All hunks must have an explicit accepted/rejected decision before final application. `apply=false` saves review decisions only. `apply=true` with all rejected marks the proposal rejected without writing files. Otherwise lock proposal and file rows, recheck creator and base hash, apply accepted hunks once, write actor AI provenance, refresh the baseline, mark applied, and store the receipt. Undo requires the current file hash to equal `appliedHash`, restores the exact base content, records a zero-counter `patch_undo` event, and marks undone.

- [ ] **Step 1: Write failing state, stale-base, creator, and idempotency tests**

```js
test("stale apply and stale undo never overwrite newer work", async () => {
  const applied = await applyProposalAsCreator();
  await editFileAsSameMember("newer learner edit");
  const undo = await undoAppliedProposal();
  assert.equal(undo.status, 409);
  assert.match(await readCurrentFile(), /newer learner edit/);
});

test("another member cannot apply, and retries have no duplicate effects", async () => {
  assert.equal((await applyAs(memberB)).status, 403);
  const one = await applyAs(memberA, { idempotencyKey: "apply-once-000001" });
  const two = await applyAs(memberA, { idempotencyKey: "apply-once-000001" });
  assert.equal(two.body.proposal.id, one.body.proposal.id);
  assert.equal(await countPatchApplyEvents(one.body.proposal.id), 1);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd artifacts/api-server && node --test tests/pair-review.test.mjs tests/pair-acceptance.test.mjs`
Expected: FAIL because review/apply/undo routes are absent.

- [ ] **Step 3: Implement the transactional lifecycle**

Hash plaintext only after decrypting and locking rows. Use proposal/action/idempotency uniqueness and compare request hashes on repeated keys. Do not invoke legacy fail-open provenance for required AI attribution. Refresh debt/baseline once and never create a second reveal-debt row for the same run.

- [ ] **Step 4: Run targeted and existing tests**

Run: `cd artifacts/api-server && node --test tests/pair-review.test.mjs tests/pair-acceptance.test.mjs tests/provenance.test.mjs tests/workspace-access.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add artifacts/api-server/src/routes/pair.ts artifacts/api-server/src/lib/pair-review.ts artifacts/api-server/tests/pair-review.test.mjs artifacts/api-server/tests/pair-acceptance.test.mjs
git commit -m "feat: review and apply AI patch proposals"
```

### Task 8: Explain-Back Response and Per-Member Reviewed Evidence

**Files:**
- Modify: `artifacts/api-server/src/routes/pair.ts`
- Create: `artifacts/api-server/src/lib/explain-back.ts`
- Test: `artifacts/api-server/tests/explain-back.test.mjs`
- Test: `artifacts/api-server/tests/pair-acceptance.test.mjs`

**Interfaces:**
- Consumes: Task 2 `explain_backs`, applied proposal state, and creator identity.
- Produces:
  - `ExplainBackResult = { proposal: ProposalView; explainBack: ExplainBackView }`.
  - `answerExplainBack(client, { proposalId, actor, response, idempotencyKey }): Promise<ExplainBackResult>`.
  - Proposal mapping adds `reviewed: boolean`; `expectedPoints` is returned only when `reviewed=true`.

Only an applied proposal with accepted AI code accepts an explain-back response. The response does not modify `tasks.completed`, resolve debt, or block navigation. Repeating the same idempotency key returns the stored response without changing timestamps.

- [ ] **Step 1: Write failing privacy and state tests**

```js
test("answers stay hidden until the creator responds and never change shared completion", async () => {
  const before = await getProposalAs(memberB);
  assert.equal(before.body.explainBack.expectedPoints, null);
  assert.equal((await respondAs(memberB, "my answer")).status, 403);
  const done = await respondAs(memberA, "The filter returns a new array and preserves the original.");
  assert.equal(done.body.proposal.reviewed, true);
  assert.deepEqual(done.body.explainBack.expectedPoints, ["returns a new array", "does not mutate the original"]);
  assert.equal(await sharedTaskCompleted(taskId), false);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd artifacts/api-server && node --test tests/explain-back.test.mjs tests/pair-acceptance.test.mjs`
Expected: FAIL because response handling is absent.

- [ ] **Step 3: Implement response persistence and mapping**

Require creator identity and an applied proposal. Keep the expected key points encrypted at rest and masked in all pre-response reads. Do not add AI grading or mastery percentages.

- [ ] **Step 4: Run targeted tests**

Run: `cd artifacts/api-server && node --test tests/explain-back.test.mjs tests/pair-acceptance.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add artifacts/api-server/src/routes/pair.ts artifacts/api-server/src/lib/explain-back.ts artifacts/api-server/tests/explain-back.test.mjs artifacts/api-server/tests/pair-acceptance.test.mjs
git commit -m "feat: store per-member explain-back evidence"
```

### Task 9: Scoped Editor Actions, Selection Capture, and Autonomy Controls

**Files:**
- Create: `artifacts/sparky/src/lib/pair-actions.ts`
- Create: `artifacts/sparky/src/components/pair-actions.tsx`
- Modify: `artifacts/sparky/src/components/code-editor.tsx`
- Modify: `artifacts/sparky/src/components/tutor-panel.tsx`
- Modify: `artifacts/sparky/src/pages/workspace.tsx`
- Modify: `artifacts/sparky/package.json`
- Test: `artifacts/sparky/tests/pair-actions.test.mjs`

**Interfaces:**
- Consumes: generated run, baseline, and autonomy hooks from Task 3.
- Produces:
  - `EditorSelection = { startLine: number; startColumn: number; endLine: number; endColumn: number; text: string }`.
  - `PairAction = "explain" | "review" | "hint" | "patch"`.
  - `buildPairRunInput({ action, question, code, baseHash, path, taskId, selection, idempotencyKey }): RunInput`.
  - `hashEditorContent(content: string): Promise<string>`, matching Task 1 `hashContent`.
  - `autonomyAllowsAction(level, action): boolean`, a UI mirror only; the server remains authoritative.
  - `PairActions` props `{ level, selection, busy, onLevelChange, onAction }`.

`CodeEditor` adds `onSelectionChange?: (selection: EditorSelection | null) => void` using Monaco `onDidChangeCursorSelection` and `model.getValueInRange`. It also accepts `modelPath`, supplied as `${projectId}:${activeFile.path}` so equal paths in different projects cannot share a model.

- [ ] **Step 1: Add failing payload/policy tests and the frontend Node test script**

```js
test("patch requests carry saved base, task, and selection", () => {
  const input = buildPairRunInput({ action: "patch", question: "improve filter", code: "const x = 1;", baseHash: "abc123", path: "main.ts", taskId: "task1", selection, idempotencyKey: "pair-action-0001" });
  assert.equal(input.kind, "patch");
  assert.equal(input.mode, "generate");
  assert.equal(input.baseHash, "abc123");
  assert.equal(input.openPath, "main.ts");
  assert.equal(input.selection, selection);
});

test("guide and review disable patch in the UI mirror", () => {
  assert.equal(autonomyAllowsAction("guide", "patch"), false);
  assert.equal(autonomyAllowsAction("review", "patch"), false);
  assert.equal(autonomyAllowsAction("pair", "patch"), true);
});
```

Add `"test": "node --test tests/*.test.mjs"` to `artifacts/sparky/package.json`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd artifacts/sparky && pnpm test`
Expected: FAIL because `pair-actions.ts` does not exist.

- [ ] **Step 3: Implement selection, action payload, and autonomy controls**

Place `PairActions` above the editor next to the current file path. Actions require no prompt: use the current task and selection to create the learner-intent text, with an optional short note field. Disable patch for Guide/Review and explain why. `TutorPanel` receives the same level and disables legacy Generate/Solution modes when the server would reject them.

- [ ] **Step 4: Wire baseline and saved-run creation in `workspace.tsx`**

Ensure a baseline after successful task/file selection. Before any pair action, await `doSave()` and stop if it fails; then compute `baseHash` from `latest.current.code` and submit. A 409 `SAVE_REQUIRED` leaves the editor untouched and asks the learner to save/retry. Patch completion invalidates proposal, run, assist, workspace, and provenance queries.

- [ ] **Step 5: Run tests and typecheck**

Run: `cd artifacts/sparky && pnpm test && pnpm run typecheck`
Expected: PASS with no new generated-client edits.

- [ ] **Step 6: Commit**

```bash
git add artifacts/sparky/src/lib/pair-actions.ts artifacts/sparky/src/components/pair-actions.tsx artifacts/sparky/src/components/code-editor.tsx artifacts/sparky/src/components/tutor-panel.tsx artifacts/sparky/src/pages/workspace.tsx artifacts/sparky/package.json artifacts/sparky/tests/pair-actions.test.mjs
git commit -m "feat: add scoped pair-programming editor actions"
```

### Task 10: Patch Review, Partial Acceptance, Explain-Back, and Authoritative Editor Reconciliation

**Files:**
- Create: `artifacts/sparky/src/lib/pair-review.ts`
- Create: `artifacts/sparky/src/components/pair-diff.tsx`
- Create: `artifacts/sparky/src/components/patch-review.tsx`
- Create: `artifacts/sparky/src/components/explain-back-card.tsx`
- Modify: `artifacts/sparky/src/components/tutor-panel.tsx`
- Modify: `artifacts/sparky/src/pages/workspace.tsx`
- Test: `artifacts/sparky/tests/pair-review.test.mjs`

**Interfaces:**
- Consumes: generated proposal/review/undo/explain-back hooks and Task 9 selection/run state.
- Produces:
  - `previewProposal(baseContent, hunks, decisions): string`, applying only accepted positions in descending offset order without touching editor state.
  - `reviewIsFinal(hunks): boolean`, true only when every hunk is accepted or rejected.
  - `canApplyProposal(proposal): boolean`, requiring final decisions, at least one accepted hunk, `status=proposed`, and `stale=false`.
  - `adoptAuthoritativeFile(file)` behavior in `workspace.tsx` that updates the active buffer, `latest.current`, Monaco model content, file query, local backup, and save state together.
  - Stable `data-testid` controls: `button-hunk-accept-${position}`, `button-hunk-reject-${position}`, `button-apply-proposal`, `button-undo-proposal`, `status-proposal-review`, `input-explain-back`, `button-submit-explain-back`.

Use the existing `@monaco-editor/react` `DiffEditor` with unique original/modified model paths containing project and proposal IDs. Preview never calls `onCode`, `schedule`, or file-save APIs.

- [ ] **Step 1: Write failing pure review-state tests**

```js
test("partial preview changes only accepted hunks and never whole-file state", () => {
  const preview = previewProposal(base, hunks, [{ position: 0, decision: "accepted" }, { position: 1, decision: "rejected" }]);
  assert.match(preview, /accepted change/);
  assert.doesNotMatch(preview, /rejected change/);
  assert.equal(base, originalBase);
});

test("application requires all decisions, one acceptance, and a fresh base", () => {
  assert.equal(canApplyProposal(proposalWithPendingHunk), false);
  assert.equal(canApplyProposal(proposalAllRejected), false);
  assert.equal(canApplyProposal(proposalReadyButStale), false);
  assert.equal(canApplyProposal(proposalReady), true);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd artifacts/sparky && pnpm test`
Expected: FAIL because review helpers do not exist.

- [ ] **Step 3: Implement proposal and explain-back components**

`PatchReviewPanel` shows rationale, concepts, risks, checks, full/partial diffs, and each hunk's pending/accepted/rejected state. Require all decisions before Apply. All-rejected final review marks the proposal rejected without changing code. `ExplainBackCard` appears after application, hides expected points until submission, and never changes the shared task checkbox.

- [ ] **Step 4: Wire server-authoritative apply/undo and remove the legacy direct edit path**

Store one idempotency key per proposal/action in a ref and reuse it for retries. On success, adopt the returned full `ProjectFileContent`; invalidate affected file, workspace, proposal-list/detail, provenance, assist/debt, and task projections. Set `loadedFile.current` and `latest.current` consistently so the path-only load effect cannot restore stale content. Do not autosave the pre-acceptance buffer afterward.

On 409 stale-base/undo responses, leave `code`, `latest.current`, Monaco content, and backups untouched and show the conflict. Remove the legacy Insert/Replace buttons from `TutorPanel`; direct learners to the reviewed patch action instead of retaining a second AI edit path.

- [ ] **Step 5: Run frontend tests and typecheck**

Run: `cd artifacts/sparky && pnpm test && pnpm run typecheck`
Expected: PASS.

- [ ] **Step 6: Browser-verify the critical lifecycle**

Using a live proposal when a provider is available, otherwise a clearly labeled fixture-backed proposal:

1. Select code, request a patch, accept one hunk and reject another, then apply.
2. Confirm only accepted content changes, provenance updates, and no pre-acceptance autosave overwrites it.
3. Undo and confirm exact restoration; edit again and confirm stale undo returns 409 without changing the newer text.
4. Submit explain-back and confirm expected points appear only afterward while `Task.completed` remains unchanged.
5. When local Clerk acceptance is available, use a second team member to confirm read-only proposal controls and independent autonomy/attempt state. Otherwise rely on the two-member API acceptance tests and record the team browser check as not run.

Expected: all relevant status regions and `data-testid` controls behave as above; evidence is labeled live or fixture-backed accurately.

- [ ] **Step 7: Commit**

```bash
git add artifacts/sparky/src/lib/pair-review.ts artifacts/sparky/src/components/pair-diff.tsx artifacts/sparky/src/components/patch-review.tsx artifacts/sparky/src/components/explain-back-card.tsx artifacts/sparky/src/components/tutor-panel.tsx artifacts/sparky/src/pages/workspace.tsx artifacts/sparky/tests/pair-review.test.mjs
git commit -m "feat: review AI patches and explain accepted changes"
```

### Task 11: Full Verification and Evidence Handoff

**Files:**
- Create: `docs/superpowers/evidence/2026-12-12-pair-core-verification.md`

**Interfaces:**
- Consumes: every prior task and the approved spec.
- Produces: final verification evidence and a clean branch ready for review/merge.

- [ ] **Step 1: Run all deterministic tests**

Run: `cd artifacts/api-server && node --test tests/*.test.mjs` and `cd artifacts/sparky && pnpm test`
Expected: all tests pass; record exact totals. Include two-member acceptance coverage when local Clerk credentials permit, and record `RUN_CLERK_ACCEPTANCE` as skipped rather than passed when unavailable.

- [ ] **Step 2: Run typecheck and production builds**

Run: `pnpm run typecheck` followed by `PORT=3000 BASE_PATH=/ VITE_GUEST_ONLY=1 pnpm run build` on Windows PowerShell.
Expected: all packages typecheck and build successfully.

- [ ] **Step 3: Re-run live-provider readiness and browser verification**

Use `RUN_LIVE_AI=1` where credentials permit. Record provider failures exactly. Verify the lifecycle in Task 10 Step 6 and confirm no UI says code ran, tests passed, or a provider succeeded without real evidence.

- [ ] **Step 4: Self-review against the spec**

Confirm: scoped actions, persisted proposals, modify-only patches, partial review, creator-only team controls, fresh attempts, per-member autonomy, explain-back, provenance/debt correctness, idempotency, stale-base safety, and legacy direct-edit removal. Phase 2/3 items remain explicitly out of scope.

- [ ] **Step 5: Write evidence, commit, and push**

Include commands, outputs, browser evidence, provider status, skipped checks and why, known limitations, and the commit range.

```bash
git add docs/superpowers/evidence/2026-12-12-pair-core-verification.md
git commit -m "test: document pair-programming core verification"
git push origin master
```

Expected: `git status -sb` shows a clean tree synchronized with `origin/master`, with every limitation reported honestly.

