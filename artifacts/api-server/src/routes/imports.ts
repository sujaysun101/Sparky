import { Router, type IRouter } from "express";
import { guest } from "../middlewares/guest";
import { HttpError, ownedProject, query, transaction, uid } from "../lib/store";
import { decryptText, encryptText } from "../lib/crypto";
import { recordProvenance } from "../lib/provenance-db";
import { languageFromPath, normalizeProjectPath, MAX_FILES_PER_PROJECT, MAX_FILE_BYTES, MAX_PROJECT_BYTES } from "../lib/file-map";

const router: IRouter = Router();
router.use(guest);

// GitHub import copies source text into the learner's project. It never runs
// repository code, never clones submodules, and never follows a URL supplied by
// the page: the only hosts it talks to are api.github.com and raw.githubusercontent.com.
const REPO_PATTERN = /^[\w.-]+\/[\w.-]+$/;
const REF_PATTERN = /^[\w.\-/]{1,120}$/;
const SKIP_DIRS = /(^|\/)(node_modules|\.git|dist|build|\.next|\.nuxt|out|vendor|target|coverage|__pycache__|\.venv|venv|\.idea|\.vscode)(\/|$)/;
const TEXT_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|py|rb|go|rs|java|kt|swift|cs|c|h|cpp|hpp|cc|php|html|css|scss|sass|less|json|yml|yaml|toml|ini|md|txt|sh|sql|vue|svelte|astro|graphql|prisma|env\.example)$/i;

interface TreeEntry { path: string; type: string; size?: number }

function timeout(): AbortSignal {
  return AbortSignal.timeout(20_000);
}

async function githubJson<T>(url: string, token: string | undefined): Promise<T> {
  const res = await fetch(url, {
    signal: timeout(),
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": "sparky-learning-import",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  });
  if (res.status === 404) throw new HttpError(404, "That repository or branch was not found. Only public repositories are supported.");
  if (res.status === 403) throw new HttpError(429, "GitHub rate limit reached. Add a GITHUB_TOKEN on the server or try again later.");
  if (!res.ok) throw new HttpError(502, `GitHub returned ${res.status}. Try again shortly.`);
  return (await res.json()) as T;
}

router.post("/projects/:projectId/import/github", async (req, res): Promise<void> => {
  const projectId = req.params.projectId;
  if (!/^[a-f0-9-]{36}$/.test(projectId)) throw new HttpError(400, "Invalid identifier.");
  await ownedProject(projectId, req.owner);

  const body = req.body as { repo?: unknown; ref?: unknown; token?: unknown };
  const repo = typeof body.repo === "string" ? body.repo.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "") : "";
  if (!REPO_PATTERN.test(repo)) throw new HttpError(400, "Enter a repository as owner/name, for example octocat/Hello-World.");
  const ref = typeof body.ref === "string" && body.ref.trim() ? body.ref.trim() : undefined;
  if (ref && !REF_PATTERN.test(ref)) throw new HttpError(400, "Invalid branch or tag name.");
  const token = typeof body.token === "string" && body.token.trim() ? body.token.trim() : process.env.GITHUB_TOKEN;

  const meta = await githubJson<{ default_branch: string; full_name: string }>(
    `https://api.github.com/repos/${repo}`,
    token,
  );
  const branch = ref ?? meta.default_branch;
  const tree = await githubJson<{ tree: TreeEntry[]; truncated?: boolean }>(
    `https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    token,
  );

  const existing = (await query("SELECT path,content FROM project_files WHERE project_id=$1", [projectId])).rows;
  const existingPaths = new Set(existing.map(row => String(row.path)));
  let totalBytes = existing.reduce((sum, row) => sum + Buffer.byteLength(decryptText(row.content), "utf8"), 0);
  let slots = MAX_FILES_PER_PROJECT - existing.length;
  const skipped: { path: string; reason: string }[] = [];
  const selected: TreeEntry[] = [];

  for (const entry of tree.tree) {
    if (entry.type !== "blob") continue;
    if (SKIP_DIRS.test(entry.path)) continue;
    if (!TEXT_FILE.test(entry.path)) continue;
    try {
      normalizeProjectPath(entry.path);
    } catch {
      skipped.push({ path: entry.path, reason: "unsupported path" });
      continue;
    }
    if (existingPaths.has(entry.path)) { skipped.push({ path: entry.path, reason: "already in project" }); continue; }
    if ((entry.size ?? 0) > MAX_FILE_BYTES) { skipped.push({ path: entry.path, reason: "file too large" }); continue; }
    if (slots <= 0) { skipped.push({ path: entry.path, reason: "file limit reached" }); continue; }
    if (totalBytes + (entry.size ?? 0) > MAX_PROJECT_BYTES) { skipped.push({ path: entry.path, reason: "project storage limit reached" }); continue; }
    totalBytes += entry.size ?? 0;
    slots -= 1;
    selected.push(entry);
  }

  const imported: { path: string; size: number }[] = [];
  for (const entry of selected) {
    const res2 = await fetch(
      `https://raw.githubusercontent.com/${repo}/${branch.split("/").map(encodeURIComponent).join("/")}/${entry.path.split("/").map(encodeURIComponent).join("/")}`,
      { signal: timeout(), headers: { "user-agent": "sparky-learning-import" } },
    );
    if (!res2.ok) { skipped.push({ path: entry.path, reason: `download failed (${res2.status})` }); continue; }
    const text = await res2.text();
    const bytes = Buffer.byteLength(text, "utf8");
    if (bytes > MAX_FILE_BYTES) { skipped.push({ path: entry.path, reason: "file too large" }); continue; }
    await transaction(async c => {
      await c.query(
        "INSERT INTO project_files (id,project_id,path,language,content) VALUES ($1,$2,$3,$4,$5)",
        [uid(), projectId, entry.path, languageFromPath(entry.path), encryptText(text)],
      );
      await recordProvenance(c, projectId, "", text);
    });
    imported.push({ path: entry.path, size: bytes });
  }

  res.status(201).json({
    repo: meta.full_name,
    ref: branch,
    truncated: Boolean(tree.truncated),
    imported,
    skipped: skipped.slice(0, 100),
  });
});

export default router;
