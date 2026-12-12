# Sparky Guided AI Pair Programmer Design

Date: 2026-12-12
Status: Proposed for approval

## Intent

Sparky should help people learn to code and build real projects alongside AI without reducing the experience to pasting prompts and accepting generated code.

The product direction is a guided AI pair programmer: a Cursor-like project IDE in which the learner remains the driver, AI assistance is scoped to the current task and code, every generated edit is reviewable, and progress is measured through decreasing dependence on assistance rather than code volume alone.

The user approved this direction in conversation on 2026-12-12.

## Why

Cursor and similar tools optimize primarily for developer output. Sparky should optimize for output plus demonstrated understanding. A successful Sparky session leaves the learner with a working project, the ability to explain its important decisions, and a better chance of completing the next similar task with less help.

The existing product already supplies the main foundation:

- Project onboarding with milestones, tasks, and concepts.
- A multi-file Monaco editor, file tree, tabs, and autosave.
- Hint, explain, solution, and generate tutor modes.
- Server-verified attempts, output caps, credit accounting, assisted review debt, and code provenance.
- A deterministic project file map and direct-import tutor context.
- Per-project provider and model selection.
- Public GitHub source import without execution.
- Persisted run tracing and honest provider failure behavior.

The next product layer should connect these pieces into a pair-programming workflow instead of adding a general autonomous coding agent.

## Initial project scope

Personal, guest, and team/workspace projects are all in scope for the guided pair-programming workflow. Team project files and task completion remain shared project state, but learning evidence is never pooled across members.

Every AI proposal, attempt baseline, acceptance, assisted-debt record, autonomy setting, and explain-back response is attributed to the individual guest or user who performed it. Existing project-wide provenance remains as an aggregate project view; new actor-attributed provenance records power each member's own evidence. A member must never see another member's assistance presented as their own learning.

In a team project, authorized members can view AI proposals relevant to the shared code, but only the member who created a proposal can review, accept, or undo it in the initial release. This keeps authorization and learning attribution unambiguous without introducing real-time multiplayer collaboration.

## Goals

1. Let a learner request help from a task, selection, file, diagnostic, or failing behavior without having to construct a detailed prompt.
2. Present every AI code change as an explicit proposal that can be inspected, explained, accepted in whole or in part, rejected, and undone.
3. Preserve and strengthen server-side attempt gates, output caps, credit accounting, provenance, and assisted review debt.
4. Teach debugging as an evidence-driven loop rather than an instant-fix interaction.
5. Give learners a useful record of concepts practiced and assistance required.
6. Increase AI autonomy only through explicit learner choice and bounded task scopes.
7. Add runtime feedback only behind an execution boundary that cannot expose the application server to learner code.

## Non-goals

- Building a complete Cursor clone or matching every professional IDE feature.
- A one-click "build this whole app" agent.
- Unrestricted multi-file edits, shell commands, package installation, or background agents.
- Automatic or invisible modification of learner files.
- Treating AI-generated grades as proof of understanding.
- Multiplayer, an LMS, instructor administration, payments, or a broad model marketplace in this project.
- Executing learner code on the application server.
- Supporting every language in the first runtime phase.

## Anti-goals and failure conditions

The project fails its purpose even if it technically works when:

- A learner can obtain a large working change without making or articulating an attempt.
- Accepted AI code is recorded as learner-written code.
- The UI claims code ran, tests passed, or a provider succeeded without real evidence.
- Retrying a request can apply a patch twice or charge twice.
- A patch based on stale file content silently overwrites newer learner work.
- The fastest path through a task is always to reveal or accept the solution.
- A mastery score is inferred merely from time spent, lines produced, or an AI's subjective judgment.
- One team member's attempts, AI assistance, or explanations are counted as another member's learning evidence.

## Approaches considered

### A. Guided AI pair programmer, chosen

Add scoped AI actions, reviewable patch proposals, explanation checkpoints, bounded autonomy, and an evidence-based debugging workflow to the existing IDE. Add browser-isolated runtime feedback only after the core workflow and a separate safety design are proven.

Tradeoff: more deliberate friction than a conventional AI IDE. The interaction must make that friction brief, contextual, and visibly useful.

Why chosen: it is the only approach that directly preserves the user's desired learning behavior while still feeling like a modern AI development environment.

### B. Course-first project studio

Embed the IDE inside prescribed lessons, quizzes, and assessments.

Tradeoff: progression is easier to control, but the product becomes a course platform rather than a place to build real projects alongside AI. This also conflicts with the current non-goal of building an LMS.

### C. Full Cursor clone with guardrails added later

Build autocomplete, terminal, codebase indexing, autonomous multi-file agents, and professional IDE features first, then constrain them for learners.

Tradeoff: high infrastructure cost and a strong risk that unrestricted generation becomes the primary workflow, undermining the product reason for existing.

## Core learner experience

The main task loop is:

```text
Understand the task
-> State a short plan or choose an approach
-> Attempt the change
-> Request scoped help
-> Inspect the proposed diff and its explanation
-> Accept all, some, or none of the hunks
-> Run available static or sandboxed checks
-> Explain the important change
-> Continue with a recommendation for the next level of independence
```

A representative task view:

```text
Task: Filter expenses by category

[Your plan]
[Editor with current attempt]

AI actions:
  Explain this code
  Review my approach
  Give me a hint
  Suggest a small patch
  Help me debug this diagnostic

Patch review:
  3 changed hunks in main.ts
  [Why this approach] [Concepts used] [Risks to check]
  [Accept hunk] [Reject hunk] [Accept all reviewed hunks]

Before continuing:
  "Why is the original expenses array left unchanged?"
  [Learner explanation]
```

Free-form tutor chat remains available, but it is not the primary way to invoke common coding actions.

## Feature requirements

### 1. Scoped AI actions

Actions can originate from the current task, selected code, current file, file map, editor diagnostic, or a sandbox failure when that phase exists.

Initial actions:

- Explain this code.
- Review my approach.
- Give me a hint.
- Suggest a small patch.
- Help me debug this diagnostic.

The server constructs the context from trusted project records after verifying the actor's existing guest, personal-project, or workspace-membership authorization. The client supplies only identifiers, selection ranges, current editor content, and optional learner intent. Context remains bounded using the existing file map and direct-import rules. The system must not claim to have inspected files that were omitted from context.

### Attempt baseline for code-producing requests

Hints and explanations remain available under the existing rules. Each new patch or other code-producing request requires a fresh, meaningful learner-written delta since the learner's last code reveal or accepted AI patch for that task. Previously accepted AI code cannot satisfy the next attempt gate.

The server derives this baseline from actor-attributed provenance and reveal/acceptance history, not from the total size of the project buffer. A learner can still revise their plan, request explanations, or reject a proposal without being forced to generate replacement code artificially. Exact normalization and the minimum delta reuse the existing deterministic attempt policy where possible and are covered by unit tests.

### 2. Patch proposals, never direct AI edits

An AI patch is a persisted proposal, not an immediate file write.

Each proposal includes:

- Project, task, initiating run, provider, and model identity.
- The creator's guest or user identity; acceptance and undo are creator-only in the initial release.
- Base file hashes and the relevant editor/draft revision.
- Proposed per-file changes and individual reviewable hunks.
- A concise rationale, concepts used, risks to verify, and suggested checks.
- Proposal status and per-hunk review state.
- Creation, review, acceptance, rejection, expiration, and undo timestamps as applicable.

Rules:

- Files change only after an explicit learner acceptance action.
- Phase 1 proposals modify existing files only. File creation, deletion, and rename operations require a later proposal schema and safety extension; they are rejected rather than approximated.
- Acceptance is transactional and validates the current base hashes before writing.
- A stale proposal cannot overwrite newer work. The learner can ask for a fresh proposal against the new base.
- Accepting some hunks does not mark the entire proposal accepted.
- Undo restores the exact pre-acceptance content and is recorded as a separate event, not deletion of history.
- Rejected or expired proposals do not change provenance.
- Accepted generated content is attributed to AI in provenance, including content later inserted through a patch UI.
- Retrying the initiating run or acceptance request is idempotent.

Existing tutor behavior that inserts or replaces an editor draft remains subject to the same provenance and undo expectations. The builder should migrate that behavior to the shared proposal model where practical rather than maintaining two conflicting edit paths.

### 3. Learning-aware diff review

The review UI explains the change at the level of the learner's actual code:

- What changed.
- Why the approach fits the task.
- Concepts used and why they matter here.
- Important alternatives or tradeoffs.
- Edge cases and checks the learner should perform.

Explanations are advisory AI content and must retain the existing verification notice. They are not treated as independently verified facts.

### 4. Explain-back checkpoints

After meaningful AI assistance, Sparky can ask one short question grounded in the changed code. Examples include predicting an edge case, explaining why original data is preserved, or identifying the line that enforces a condition.

Initial behavior:

- A checkpoint is required after a learner accepts AI-generated code. Hints and explanations alone do not require one.
- The learner submits a short explanation before marking that assisted task reviewed for themselves.
- Reviewed state is per member and separate from the existing shared `tasks.completed` boolean. Explain-back does not block task completion, navigation, or the next task, but unreviewed assistance is clearly labeled and does not count as independent learning evidence.
- The explanation is stored with the proposal, task, and responding member.
- After submission, Sparky reveals the expected key points or a reference explanation for self-comparison.
- The first version does not use an AI score as a hard pass/fail judgment.

Later rubric-based AI feedback may be added as advisory feedback, but autonomy and mastery cannot depend solely on that score.

### 5. Graduated autonomy

The product vocabulary is:

1. Guide: explanations, questions, and hints.
2. Pair: small patch proposals after an attempt.
3. Review: the learner writes first and AI primarily reviews.
4. Delegate: the learner assigns a bounded task and reviews the result.

Initial implementation scope is Guide and Pair, with Review as a workflow option. Delegate is a later phase and must not be implied by an enabled UI control before it exists.

Autonomy storage and server enforcement are part of Phase 1 because patch behavior depends on them. The default for every learner, including each member of a team project, is Pair. Guide rejects code-producing patch actions while retaining explanations and hints. Review permits approach and code feedback but does not offer generated patch acceptance. Delegate remains unavailable.

Autonomy is an explicit per-member, per-project setting with an account-level default. Team members do not inherit one another's setting. Sparky may recommend a change using evidence such as independent attempts and accepted-assistance ratios, but it cannot silently increase autonomy. Changing a setting does not bypass existing attempt, credit, cap, or debt rules. The richer recommendation and evidence UI arrives in Phase 2.

### 6. Debugging workflow

The debugging interaction is structured as:

```text
Observed behavior
-> Expected behavior
-> Hypothesis
-> Smallest useful observation or instrumentation
-> Evidence
-> Smallest candidate fix
-> Verification
```

Before a runtime exists, this workflow uses editor diagnostics, static source context, and learner-supplied observations without claiming they came from execution. When sandbox output exists, the UI distinguishes compiler/static diagnostics from actual console, test, and runtime evidence.

AI may suggest hypotheses, observations, or a small patch. It must not state that a fix works unless a real check has verified it.

### 7. Evidence of learning

Extend current task, concept, provenance, and assisted-debt records into a learner-facing progress view showing evidence for the signed-in member or current guest only:

- Concepts practiced and revisited.
- Tasks completed with and without code reveals.
- Learner-written, AI-written, and pasted character trends.
- Independent attempts after earlier assisted debt.
- Explain-back completion and per-member reviewed state.
- Assistance level chosen over time.

Project-wide aggregates remain available only where the existing product already exposes project progress. They are never relabeled as an individual member's learning.

Use descriptive evidence such as "implemented filtering without a code reveal" rather than unsupported mastery percentages. Do not present character ratios as a complete measure of understanding.

## Guardrails and trust boundaries

- All attempt, cap, charge, acceptance, provenance, and autonomy checks are enforced on the server.
- Every mutating proposal action rechecks project access and creator identity. Workspace membership alone does not let one member accept or undo another member's proposal.
- Generated patch content is untrusted provider output until schema, size, path, and cap validation succeeds.
- Patch paths use the existing safe project-path rules. Absolute paths, traversal, reserved paths, and unexpected file types are rejected.
- Patch size limits cover lines, files, hunks, and total response bytes. The builder derives exact limits from the existing output-cap policy and records them as deterministic policy constants with tests.
- Patch actions that reveal code follow the existing generation/solution charging and review-debt rules without double-charging or opening duplicate debt.
- Existing reveal-debt behavior remains intact. Accepted patches add review evidence without creating duplicate obligations for the same run.
- Provider failures preserve learner work, refund reservations on terminal failure, and remain retryable only under the current policy.
- Provider/model routing follows the project selection implemented in the current AI layer. A selected provider is not reported as available until a real call succeeds.
- Every AI-originated change remains attributable in run history and provenance.

## Runtime and sandbox phase

Runtime feedback is a separate gated phase, not permission to execute code in the API process.

First runtime target: static HTML, CSS, and browser JavaScript in a sandboxed browser frame or worker, with TypeScript transpilation only if it can be performed entirely within that browser boundary.

Required properties:

- No application-server execution of learner code.
- No parent DOM access.
- No ambient cookies, storage, or authenticated browser session access.
- Network access denied by default.
- No Node.js APIs, arbitrary package installation, shell, or filesystem access.
- Bounded execution time and output size.
- Clearly labeled console, runtime error, and test results produced by the sandbox itself.

Initial test contract:

- Learners write tests in conventional project test files such as `tests/*.test.js`; the builder finalizes the exact pattern during the sandbox design.
- The sandbox supplies a small built-in `test(name, fn)` and assertion API. It does not emulate Node.js, import a package runner, or call external services.
- Discovery is limited to the allowed project test paths, and each test has bounded execution time and captured assertions/console output.
- The UI calls these results "browser sandbox tests" and reports pass/fail only from actual harness results, never from AI commentary.

Python, Java, C++, SQL, and other server-oriented runtimes require a separate isolated execution service and security review. They are not part of the initial runtime commitment.

## Data and API direction

The builder should use the existing OpenAPI, generated client, Zod validation, PostgreSQL, and encryption conventions.

Conceptually new persisted records are:

- AI patch proposals and their per-file/per-hunk changes and review states.
- Explain-back prompts and learner responses linked to a proposal, task, and responding member.
- Per-member, per-project autonomy settings and evidence events.
- Actor-attributed content-delta/provenance events that can power both individual evidence and the existing project aggregate.

The exact table and endpoint decomposition is left to the builder, subject to these invariants:

- Every learning record carries the acting guest or user identity where team access is possible.
- Base revisions and acceptance are transactional.
- Sensitive project content follows current encryption conventions.
- Retries are idempotent.
- Historical proposals are not destructively rewritten after review.
- Existing runs, ledger, provenance, and debt records remain authoritative for their current responsibilities.
- Generated OpenAPI clients and Zod schemas are regenerated from the contract rather than independently hand-edited.

## Delivery phases and acceptance evidence

### Phase 0: Main-flow readiness

Before dependent AI features are presented as working:

- At least one configured provider completes a real plan or tutor request, or the environment explicitly remains labeled provider-unavailable.
- The existing live-provider acceptance path is run where credentials permit.
- Curated sample behavior remains clearly distinguished from live AI behavior.

### Phase 1: Pair-programming core

Ship scoped actions, per-member autonomy enforcement, persisted patch proposals, hunk review, transactional acceptance, undo, stale-base rejection, fresh-attempt baselines, correct actor-attributed provenance, and initial explain-back storage.

Minimum evidence:

- Unit tests for cap, stale-base, idempotency, review-state, fresh-attempt, autonomy, and provenance rules.
- API tests showing no file mutation before acceptance and no double application on retry.
- Team-project tests showing that one member cannot accept another member's proposal or inherit their attempt, autonomy, debt, or explain-back evidence.
- Browser verification of selection action, proposal, partial acceptance, rejection, and undo.
- No execution claim is made in this phase.

### Phase 2: Debugging and learner evidence

Ship structured debugging with static diagnostics, project autonomy settings, and the learner evidence view.

Minimum evidence:

- Static and runtime-originated messages are never conflated.
- Autonomy recommendations do not silently change settings or bypass guardrails.
- Evidence figures reconcile with existing ledger and provenance records.

### Phase 3: Browser-isolated runtime

Ship the restricted browser runtime only after its threat model and isolation tests are approved.

Minimum evidence:

- Parent-page, network, storage, and credential isolation tests.
- Timeout and output-bound tests.
- Real preview/console/test results shown with their actual source.
- No API-server code execution path exists.

### Later phases

Bounded Delegate workflows, GitHub pull-request review, richer language runtimes, and collaboration each require separate product and safety approval. They are not included in this design's initial delivery commitment.

## Measurement

Instrument first, then set targets from observed baselines:

- Task completion with and without code reveals.
- Time from first attempt to verified task completion.
- Accepted AI share over time.
- Independent completion after earlier assisted debt.
- Explain-back completion.
- Debug loops that reach a real verified check.
- Provider failure and patch stale-base rates.

No adoption, learning, or performance improvement is claimed before these measurements exist.

## Decisions made for this design

These are product/design calls, not claims that the user specified each detail:

- Personal, guest, and team projects are included, as chosen by the user. Learning evidence is per member; shared project progress stays separate.
- Only a proposal's creator can accept or undo it in the initial team-project release.
- Free-form chat remains secondary to scoped coding actions.
- Every new code-producing request requires fresh learner work since that learner's last reveal or accepted patch.
- Explain-back starts as stored self-explanation and self-comparison, not AI-passed grading. It is required after accepted AI code and creates per-member reviewed evidence without blocking task completion.
- Autonomy is explicit per member per project, defaults to Pair, is enforced from Phase 1, and never silently increases. Guide blocks patches; Review gives feedback without patch acceptance.
- Phase 1 patches modify existing files only; create, delete, and rename operations are deferred.
- Static diagnostics precede runtime execution.
- Browser HTML/CSS/JavaScript is the first and only initial runtime target, with a built-in `test`/assert harness and conventional learner test files.
- Provider readiness and sandbox isolation are explicit delivery gates.

## Left to the builder

- Exact React component decomposition within the current workspace shell.
- Diff parsing/rendering library and hunk representation, provided stale-base and idempotency invariants hold.
- Exact database tables, endpoint names, and migration sequence consistent with current conventions.
- Concrete patch size limits derived from current assist policy.
- Browser worker/frame implementation for the later sandbox phase.
- Test fixtures and the smallest viable vertical slices within each approved phase.
