/**
 * Deterministic project file map and tutor context builder.
 *
 * The tutor never receives an entire repository. It receives a compact map of
 * every file plus the full text of the files directly imported by the file the
 * learner has open. This module is pure so it can be unit tested without a
 * database or an AI provider.
 */

export const MAX_PROJECT_PATH_LENGTH = 240;
export const MAX_FILES_PER_PROJECT = 500;
export const MAX_FILE_BYTES = 100_000;
export const MAX_PROJECT_BYTES = 2_000_000;

/** The one file every new project starts with, so the editor is never empty. */
export function starterFile(language: string): { path: string; content: string } {
  const content = language === "Python"
    ? "# Your expense tracker starts here.\n# Describe an expense with a name, amount, and category.\n\nexpenses = []\n"
    : ["JavaScript", "TypeScript", "React"].includes(language)
      ? "// Your expense tracker starts here.\n// Describe an expense with a name, amount, and category.\n\nconst expenses = [];\n"
      : "";
  const path = language === "Python"
    ? "main.py"
    : language === "TypeScript"
      ? "main.ts"
      : language === "React"
        ? "App.jsx"
        : language === "HTML/CSS"
          ? "index.html"
          : language === "Java"
            ? "Main.java"
            : language === "C++"
              ? "main.cpp"
              : language === "SQL"
                ? "queries.sql"
                : "main.js";
  return { path, content };
}

export interface SourceFile {
  path: string;
  content: string;
  language?: string | null;
}

export interface FileMapEntry {
  path: string;
  language: string;
  size: number;
  imports: string[];
  exports: string[];
  summary: string;
  importedBy: string[];
}

export interface ContextFile {
  path: string;
  language: string;
  content: string;
  truncated: boolean;
}

export interface TutorContext {
  openFilePath: string | null;
  fileMap: FileMapEntry[];
  directImports: ContextFile[];
  omittedFiles: number;
  note: string;
}

const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  ts: "typescript",
  tsx: "typescript",
  py: "python",
  java: "java",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  cs: "csharp",
  go: "go",
  rs: "rust",
  rb: "ruby",
  php: "php",
  sql: "sql",
  html: "html",
  htm: "html",
  css: "css",
  scss: "scss",
  json: "json",
  md: "markdown",
  yml: "yaml",
  yaml: "yaml",
  sh: "shell",
  bash: "shell",
  txt: "plaintext",
};

const CODE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".java", ".cpp", ".cc", ".cxx", ".h", ".hpp", ".cs", ".go", ".rs", ".rb", ".php", ".sql", ".html", ".htm", ".css", ".scss", ".json"];

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export function languageFromPath(path: string): string {
  const dot = path.lastIndexOf(".");
  if (dot < 0) return "plaintext";
  return LANGUAGE_BY_EXTENSION[path.slice(dot + 1).toLowerCase()] ?? "plaintext";
}

export function languageLabel(language: string): string {
  const labels: Record<string, string> = {
    javascript: "JavaScript",
    typescript: "TypeScript",
    python: "Python",
    java: "Java",
    c: "C",
    cpp: "C++",
    csharp: "C#",
    go: "Go",
    rust: "Rust",
    ruby: "Ruby",
    php: "PHP",
    sql: "SQL",
    html: "HTML",
    css: "CSS",
    scss: "SCSS",
    json: "JSON",
    markdown: "Markdown",
    yaml: "YAML",
    shell: "Shell",
    plaintext: "Text",
  };
  return labels[language] ?? language;
}

export function normalizeProjectPath(raw: string): string {
  const value = raw.trim().replace(/\\/g, "/").replace(/\/{2,}/g, "/");
  if (!value) throw new Error("Enter a file path.");
  if (value.length > MAX_PROJECT_PATH_LENGTH) throw new Error(`File paths are limited to ${MAX_PROJECT_PATH_LENGTH} characters.`);
  if (value.startsWith("/") || /^[a-z]:\//i.test(value)) throw new Error("Use a path relative to the project root, not an absolute path.");
  const segments = value.split("/");
  if (segments.some(segment => segment === "" || segment === "." || segment === "..")) {
    throw new Error("File paths cannot contain empty, current (.) or parent (..) folders.");
  }
  if (segments.some(segment => WINDOWS_RESERVED.test(segment))) throw new Error("That path uses a reserved system name.");
  if (/[<>:"|?*\u0000-\u001f]/.test(value)) throw new Error("File paths cannot contain control characters or < > : \" | ? *.");
  return value;
}

export function extensionOf(path: string): string {
  const slash = path.lastIndexOf("/");
  const dot = path.lastIndexOf(".");
  return dot > slash ? path.slice(dot).toLowerCase() : "";
}

export function dirname(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

function unique(values: string[], limit = 40): string[] {
  return [...new Set(values.map(value => value.trim()).filter(Boolean))].slice(0, limit);
}

function stripComment(line: string): string {
  return line
    .replace(/^\s*(?:\/\/+|#+|--+|<!--|\*+|\/\*+)\s?/, "")
    .replace(/\s*(?:-->|\*\/)\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function oneLineSummary(content: string): string {
  const lines = content.split(/\r?\n/);
  let inBlockComment = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (inBlockComment) {
      const end = stripComment(line);
      if (end) return end.slice(0, 180);
      if (line.includes("*/")) inBlockComment = false;
      continue;
    }
    if (line.startsWith("/*") || line.startsWith("<!--")) {
      const text = stripComment(line);
      if (text) return text.slice(0, 180);
      inBlockComment = true;
      continue;
    }
    if (/^(\/\/|#|--|\*)/.test(line)) {
      const text = stripComment(line);
      if (text) return text.slice(0, 180);
      continue;
    }
    if (/^(import|export\s+\{|from|package|use|using|require)\b/.test(line)) continue;
    if (/^[{}[\]();,]+$/.test(line)) continue;
    return stripComment(line).slice(0, 180);
  }
  return "No description yet.";
}

function parseJavaScript(content: string): { imports: string[]; exports: string[] } {
  const imports: string[] = [];
  const exports: string[] = [];
  const importPatterns = [
    /(?:^|\n)\s*import\s+(?:type\s+)?(?:[^'";]*?\s+from\s+)?["']([^"']+)["']/g,
    /(?:^|\n)\s*export\s+(?:type\s+)?(?:\*|\{[^}]*\})\s+from\s+["']([^"']+)["']/g,
    /\brequire\(\s*["']([^"']+)["']\s*\)/g,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of importPatterns) {
    for (const match of content.matchAll(pattern)) if (match[1]) imports.push(match[1]);
  }

  const namedExport = /\bexport\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g;
  for (const match of content.matchAll(namedExport)) if (match[1]) exports.push(match[1]);
  if (/\bexport\s+default\b/.test(content) && exports.length === 0) exports.push("default");

  const exportList = /\bexport\s*\{([^}]+)\}/g;
  for (const match of content.matchAll(exportList)) {
    for (const part of (match[1] ?? "").split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name && /^[A-Za-z_$][\w$]*$/.test(name)) exports.push(name);
    }
  }
  if (/\bmodule\.exports\s*=/.test(content)) exports.push("module.exports");
  for (const match of content.matchAll(/\bexports\.([A-Za-z_$][\w$]*)\s*=/g)) if (match[1]) exports.push(match[1]);

  return { imports: unique(imports), exports: unique(exports) };
}

function parsePython(content: string): { imports: string[]; exports: string[] } {
  const imports: string[] = [];
  const exports: string[] = [];
  for (const match of content.matchAll(/^\s*from\s+([\w.]+)\s+import\b/gm)) if (match[1]) imports.push(match[1]);
  for (const match of content.matchAll(/^\s*import\s+([\w.]+)/gm)) if (match[1]) imports.push(match[1]);
  for (const match of content.matchAll(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)|^\s*class\s+([A-Za-z_]\w*)/gm)) {
    const name = match[1] ?? match[2];
    if (name && !name.startsWith("_")) exports.push(name);
  }
  return { imports: unique(imports), exports: unique(exports) };
}

function parseCLike(content: string): { imports: string[]; exports: string[] } {
  const imports: string[] = [];
  const exports: string[] = [];
  for (const match of content.matchAll(/^\s*#include\s*[<"]([^>"]+)[>"]/gm)) if (match[1]) imports.push(match[1]);
  for (const match of content.matchAll(/^\s*(?:public\s+)?(?:final\s+)?(?:class|interface|enum)\s+([A-Za-z_]\w*)/gm)) if (match[1]) exports.push(match[1]);
  return { imports: unique(imports), exports: unique(exports) };
}

function parseHtml(content: string): { imports: string[]; exports: string[] } {
  const imports: string[] = [];
  for (const match of content.matchAll(/<(?:script|link|img)\b[^>]*\b(?:src|href)=["']([^"']+)["']/gi)) if (match[1]) imports.push(match[1]);
  return { imports: unique(imports), exports: [] };
}

function parseCss(content: string): { imports: string[]; exports: string[] } {
  const imports: string[] = [];
  for (const match of content.matchAll(/@import\s+(?:url\()?["']([^"']+)["']/g)) if (match[1]) imports.push(match[1]);
  return { imports: unique(imports), exports: [] };
}

export function analyzeFile(file: SourceFile): Omit<FileMapEntry, "importedBy"> {
  const language = file.language || languageFromPath(file.path);
  const ext = extensionOf(file.path);
  let parsed: { imports: string[]; exports: string[] } = { imports: [], exports: [] };
  if (["javascript", "typescript"].includes(language)) parsed = parseJavaScript(file.content);
  else if (language === "python") parsed = parsePython(file.content);
  else if (["java", "c", "cpp", "csharp", "go", "rust"].includes(language)) parsed = parseCLike(file.content);
  else if (language === "html") parsed = parseHtml(file.content);
  else if (["css", "scss"].includes(language)) parsed = parseCss(file.content);

  return {
    path: file.path,
    language,
    size: Buffer.byteLength(file.content, "utf8"),
    imports: parsed.imports,
    exports: parsed.exports,
    summary: oneLineSummary(file.content),
  };
}

function resolveImport(fromPath: string, specifier: string, known: Set<string>): string | null {
  const value = specifier.trim();
  if (!value || /^[a-z]+:\/\//i.test(value) || value.startsWith("//")) return null;

  const candidates: string[] = [];
  if (value.startsWith(".")) {
    const base = dirname(fromPath);
    const parts = `${base ? `${base}/` : ""}${value}`.split("/");
    const resolved: string[] = [];
    for (const part of parts) {
      if (!part || part === ".") continue;
      if (part === "..") resolved.pop();
      else resolved.push(part);
    }
    const joined = resolved.join("/");
    candidates.push(joined);
    if (!CODE_EXTENSIONS.some(ext => joined.toLowerCase().endsWith(ext))) {
      for (const ext of CODE_EXTENSIONS) candidates.push(`${joined}${ext}`);
      for (const ext of CODE_EXTENSIONS) candidates.push(`${joined}/index${ext}`);
    }
  } else if (/^[@~]\//.test(value)) {
    return null;
  } else {
    // Python absolute imports, optionally rooted at the project.
    const asPath = value.replace(/\./g, "/");
    candidates.push(asPath, `${asPath}.py`, `${asPath}/__init__.py`);
  }

  for (const candidate of candidates) if (known.has(candidate)) return candidate;
  return null;
}

export function buildFileMap(files: SourceFile[]): FileMapEntry[] {
  const entries = files.map(file => ({ ...analyzeFile(file), importedBy: [] as string[] }));
  const known = new Set(entries.map(entry => entry.path));
  const byPath = new Map(entries.map(entry => [entry.path, entry]));
  for (const entry of entries) {
    for (const specifier of entry.imports) {
      const target = resolveImport(entry.path, specifier, known);
      if (target && target !== entry.path) byPath.get(target)?.importedBy.push(entry.path);
    }
  }
  for (const entry of entries) entry.importedBy = unique(entry.importedBy);
  return entries.sort((a, b) => a.path.localeCompare(b.path));
}

export interface TutorContextOptions {
  maxFileMapEntries?: number;
  maxImportFiles?: number;
  maxImportChars?: number;
  maxContextChars?: number;
}

export function buildTutorContext(
  files: SourceFile[],
  openPath: string | null | undefined,
  options: TutorContextOptions = {},
): TutorContext {
  const maxFileMapEntries = options.maxFileMapEntries ?? 250;
  const maxImportFiles = options.maxImportFiles ?? 8;
  const maxImportChars = options.maxImportChars ?? 8_000;
  const maxContextChars = options.maxContextChars ?? 48_000;

  const map = buildFileMap(files);
  const byPath = new Map(map.map(entry => [entry.path, entry]));
  const sourceByPath = new Map(files.map(file => [file.path, file]));
  const normalizedOpen = openPath ? normalizeProjectPath(openPath) : null;
  const openEntry = normalizedOpen ? byPath.get(normalizedOpen) : undefined;

  const directPaths = new Set<string>();
  if (openEntry) {
    for (const specifier of openEntry.imports) {
      const target = resolveImport(openEntry.path, specifier, new Set(byPath.keys()));
      if (target) directPaths.add(target);
    }
  }

  const prioritized = [...map].sort((a, b) => {
    const rank = (entry: FileMapEntry) =>
      entry.path === openEntry?.path ? 0
        : directPaths.has(entry.path) ? 1
          : openEntry && entry.importedBy.includes(openEntry.path) ? 2
            : openEntry && dirname(entry.path) === dirname(openEntry.path) ? 3
              : 4;
    return rank(a) - rank(b) || a.path.localeCompare(b.path);
  });

  let used = 0;
  const fileMap: FileMapEntry[] = [];
  for (const entry of prioritized) {
    if (fileMap.length >= maxFileMapEntries) break;
    const compact: FileMapEntry = {
      ...entry,
      imports: entry.imports.slice(0, 12),
      exports: entry.exports.slice(0, 12),
      importedBy: entry.importedBy.slice(0, 12),
      summary: entry.summary.slice(0, 180),
    };
    const cost = JSON.stringify(compact).length;
    if (used + cost > maxContextChars) break;
    fileMap.push(compact);
    used += cost;
  }

  const directImports: ContextFile[] = [];
  for (const path of directPaths) {
    if (directImports.length >= maxImportFiles) break;
    const source = sourceByPath.get(path);
    if (!source) continue;
    const remaining = Math.max(0, maxContextChars - used);
    const limit = Math.min(maxImportChars, remaining);
    if (limit < 200) break;
    const content = source.content.slice(0, limit);
    directImports.push({
      path,
      language: source.language || languageFromPath(path),
      content,
      truncated: source.content.length > content.length,
    });
    used += content.length;
  }

  return {
    openFilePath: openEntry?.path ?? normalizedOpen,
    fileMap,
    directImports,
    omittedFiles: Math.max(0, map.length - fileMap.length),
    note: openEntry
      ? "The learner's current editor buffer is supplied separately as `code`. The file map and direct imports below are the saved project context."
      : "No saved file matches the open editor path. Use the file map and the supplied `code` buffer as the project context.",
  };
}
