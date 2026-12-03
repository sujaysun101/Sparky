import * as monaco from "monaco-editor";
import { loader } from "@monaco-editor/react";
import editorWorker from "monaco-editor/editor/editor.worker.js?worker";
import jsonWorker from "monaco-editor/language/json/json.worker.js?worker";
import cssWorker from "monaco-editor/language/css/css.worker.js?worker";
import htmlWorker from "monaco-editor/language/html/html.worker.js?worker";
import tsWorker from "monaco-editor/language/typescript/ts.worker.js?worker";

/**
 * Bundle Monaco and its language workers locally instead of loading them from
 * a CDN. The editor must keep working inside the Replit preview, offline, and
 * without introducing a third-party runtime dependency.
 */
(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
  getWorker(_moduleId: string, label: string) {
    if (label === "json") return new jsonWorker();
    if (label === "css" || label === "scss" || label === "less") return new cssWorker();
    if (label === "html" || label === "handlebars" || label === "razor") return new htmlWorker();
    if (label === "typescript" || label === "javascript") return new tsWorker();
    return new editorWorker();
  },
};

loader.config({ monaco });

export const MONACO_THEME = "vs-dark";

export function monacoLanguage(language: string): string {
  const key = language.trim().toLowerCase();
  if (key === "html/css") return "html";
  if (key === "c++") return "cpp";
  if (key === "c#") return "csharp";
  if (key === "react") return "javascript";
  if (key === "text" || key === "plaintext" || !key) return "plaintext";
  return key;
}
