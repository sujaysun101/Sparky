import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, FileCode2, FilePlus2, Folder, Github, Loader2, Trash2, X } from "lucide-react";

export interface ProjectFileMeta {
  id: string;
  path: string;
  language: string;
  size: number;
  updatedAt: string;
}

interface TreeNode {
  name: string;
  path: string;
  file?: ProjectFileMeta;
  children: Map<string, TreeNode>;
}

function buildTree(files: ProjectFileMeta[]): TreeNode {
  const root: TreeNode = { name: "", path: "", children: new Map() };
  for (const file of files) {
    const parts = file.path.split("/");
    let node = root;
    parts.forEach((part, index) => {
      const path = parts.slice(0, index + 1).join("/");
      let child = node.children.get(part);
      if (!child) {
        child = { name: part, path, children: new Map() };
        node.children.set(part, child);
      }
      if (index === parts.length - 1) child.file = file;
      node = child;
    });
  }
  return root;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function FileTree({
  files,
  activePath,
  onSelect,
  onCreate,
  onDelete,
  onImport,
  busy,
}: {
  files: ProjectFileMeta[];
  activePath: string | null;
  onSelect: (path: string) => void;
  onCreate: (path: string) => Promise<void>;
  onDelete: (path: string) => Promise<void>;
  onImport?: (repo: string) => Promise<string>;
  busy?: boolean;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [repo, setRepo] = useState("");
  const [newPath, setNewPath] = useState("");
  const [error, setError] = useState<string | null>(null);
  const tree = useMemo(() => buildTree(files), [files]);

  const toggle = (path: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  async function submitCreate() {
    const path = newPath.trim().replace(/\\/g, "/");
    if (!path) return;
    setError(null);
    try {
      await onCreate(path);
      setCreating(false);
      setNewPath("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the file.");
    }
  }

  async function submitImport() {
    const value = repo.trim();
    if (!value || !onImport) return;
    setError(null);
    setImportNote(null);
    setImportBusy(true);
    try {
      const note = await onImport(value);
      setImportNote(note);
      setRepo("");
      setImporting(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import that repository.");
    } finally {
      setImportBusy(false);
    }
  }

  const renderNode = (node: TreeNode, depth: number): React.ReactNode => {
    if (node.file) {
      const active = node.path === activePath;
      return (
        <div key={node.path}>
          <div
            className={`group flex items-center gap-1 rounded px-1.5 py-1 text-xs ${
              active ? "bg-primary/15 text-foreground ring-1 ring-primary/30" : "text-muted-foreground hover:bg-muted"
            }`}
            style={{ paddingLeft: `${6 + depth * 10}px` }}
          >
            <button
              type="button"
              onClick={() => onSelect(node.path)}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              title={node.path}
              aria-current={active ? "true" : undefined}
            >
              <FileCode2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="truncate font-mono">{node.name}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`Delete ${node.path}? This cannot be undone.`)) {
                  void onDelete(node.path).catch((err) =>
                    setError(err instanceof Error ? err.message : "Could not delete the file."),
                  );
                }
              }}
              className="hidden shrink-0 rounded p-0.5 text-muted-foreground hover:text-destructive group-hover:block"
              aria-label={`Delete ${node.path}`}
            >
              <Trash2 className="h-3 w-3" aria-hidden />
            </button>
          </div>
        </div>
      );
    }
    const isCollapsed = collapsed.has(node.path);
    return (
      <div key={node.path}>
        <button
          type="button"
          onClick={() => toggle(node.path)}
          className="flex w-full items-center gap-1 rounded px-1.5 py-1 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground hover:bg-muted"
          style={{ paddingLeft: `${4 + depth * 10}px` }}
        >
          {isCollapsed ? <ChevronRight className="h-3 w-3" aria-hidden /> : <ChevronDown className="h-3 w-3" aria-hidden />}
          <Folder className="h-3 w-3" aria-hidden />
          <span className="truncate font-mono normal-case">{node.name}</span>
        </button>
        {!isCollapsed && [...node.children.values()].map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  return (
    <div className="flex min-h-0 w-44 shrink-0 flex-col border-r border-white/10 bg-[hsl(222_20%_16%)] text-white/80">
      <div className="flex items-center justify-between border-b border-white/10 px-2 py-1.5">
        <span className="font-mono text-[10px] uppercase tracking-wider text-white/45">Explorer</span>
        <div className="flex items-center gap-1">
          {onImport && (
            <button
              type="button"
              onClick={() => { setImporting((v) => !v); setCreating(false); setError(null); setImportNote(null); }}
              className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10px] text-white/70 hover:bg-white/10"
              data-testid="button-import-github"
              title="Import source files from a public GitHub repository"
            >
              <Github className="h-3 w-3" aria-hidden /> GitHub
            </button>
          )}
          <button
            type="button"
            onClick={() => { setCreating(true); setImporting(false); setError(null); }}
            className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10px] text-white/70 hover:bg-white/10"
            data-testid="button-new-file"
          >
            <FilePlus2 className="h-3 w-3" aria-hidden /> New
          </button>
        </div>
      </div>
      {importing && onImport && (
        <form
          className="border-b border-white/10 p-2"
          onSubmit={(e) => { e.preventDefault(); void submitImport(); }}
        >
          <input
            autoFocus
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { setImporting(false); setRepo(""); } }}
            placeholder="owner/repo"
            aria-label="GitHub repository to import"
            className="w-full rounded border border-white/20 bg-black/30 px-2 py-1 font-mono text-[11px] text-white outline-none focus:border-[hsl(14_78%_55%)]"
          />
          <div className="mt-1.5 flex items-center gap-1">
            <button type="submit" disabled={importBusy || !repo.trim()} className="rounded bg-[hsl(14_78%_47%)] px-2 py-0.5 text-[11px] text-white disabled:opacity-50">
              {importBusy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : "Import"}
            </button>
            <button type="button" onClick={() => { setImporting(false); setRepo(""); }} className="rounded px-2 py-0.5 text-[11px] text-white/60 hover:bg-white/10">
              Cancel
            </button>
          </div>
          <p className="mt-1 text-[10px] leading-4 text-white/40">Public repos only. Source text files are copied; repo code is never executed.</p>
        </form>
      )}
      {importNote && <p role="status" className="border-b border-white/10 px-2 py-1 text-[10px] text-[hsl(150_45%_70%)]">{importNote}</p>}
      {creating && (
        <form
          className="border-b border-white/10 p-2"
          onSubmit={(e) => { e.preventDefault(); void submitCreate(); }}
        >
          <input
            autoFocus
            value={newPath}
            onChange={(e) => setNewPath(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { setCreating(false); setNewPath(""); } }}
            placeholder="src/app.ts"
            aria-label="New file path"
            className="w-full rounded border border-white/20 bg-black/30 px-2 py-1 font-mono text-[11px] text-white outline-none focus:border-[hsl(14_78%_55%)]"
          />
          <div className="mt-1.5 flex gap-1">
            <button type="submit" disabled={busy || !newPath.trim()} className="rounded bg-[hsl(14_78%_47%)] px-2 py-0.5 text-[11px] text-white disabled:opacity-50">
              {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : "Create"}
            </button>
            <button type="button" onClick={() => { setCreating(false); setNewPath(""); }} className="rounded px-2 py-0.5 text-[11px] text-white/60 hover:bg-white/10">
              Cancel
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="border-b border-white/10 px-2 py-1 text-[10px] text-[hsl(356_80%_75%)]">{error}</p>}
      <div className="min-h-0 flex-1 overflow-auto p-1">
        {files.length === 0 ? (
          <p className="p-2 text-[11px] text-white/45">No files yet. Add one to start building.</p>
        ) : (
          [...tree.children.values()].map((node) => renderNode(node, 0))
        )}
      </div>
      <div className="border-t border-white/10 px-2 py-1 font-mono text-[10px] text-white/35">
        {files.length} file{files.length === 1 ? "" : "s"} · {formatSize(files.reduce((sum, f) => sum + f.size, 0))}
      </div>
    </div>
  );
}

export function EditorTabs({
  tabs,
  activePath,
  onSelect,
  onClose,
}: {
  tabs: string[];
  activePath: string | null;
  onSelect: (path: string) => void;
  onClose: (path: string) => void;
}) {
  if (tabs.length === 0) return null;
  return (
    <div role="tablist" aria-label="Open files" className="flex overflow-x-auto border-b border-white/10 bg-[hsl(222_20%_18%)]">
      {tabs.map((path) => {
        const active = path === activePath;
        return (
          <div
            key={path}
            role="tab"
            aria-selected={active}
            className={`group flex shrink-0 items-center gap-1 border-r border-white/10 px-3 py-1.5 font-mono text-[11px] ${
              active ? "bg-[hsl(222_22%_14%)] text-white" : "text-white/50 hover:bg-white/5"
            }`}
          >
            <button type="button" onClick={() => onSelect(path)} className="max-w-[180px] truncate" title={path}>
              {path.split("/").pop()}
            </button>
            <button
              type="button"
              onClick={() => onClose(path)}
              className="rounded p-0.5 text-white/35 hover:bg-white/10 hover:text-white"
              aria-label={`Close ${path}`}
            >
              <X className="h-3 w-3" aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}
