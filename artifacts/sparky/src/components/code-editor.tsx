import { useRef } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import type { editor as MonacoEditor } from "monaco-editor";
import { useSettings } from "@/lib/settings";
import { MONACO_THEME, monacoLanguage } from "@/lib/monaco-setup";

const FONT_BY_SETTING = { sm: 12, md: 13, lg: 15 } as const;

export function CodeEditor({
  value,
  onChange,
  language,
  path,
  onCursorChange,
}: {
  value: string;
  onChange: (v: string) => void;
  language: string;
  path: string;
  cursorPosition?: number;
  onCursorChange: (position: number) => void;
}) {
  const editor = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);
  const { settings } = useSettings();

  const onMount: OnMount = (instance) => {
    editor.current = instance;
    instance.onDidChangeCursorPosition((event) => {
      onCursorChange(instance.getModel()?.getOffsetAt(event.position) ?? 0);
    });
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[hsl(222_22%_14%)]">
      <Editor
        path={path}
        language={monacoLanguage(language)}
        value={value}
        theme={MONACO_THEME}
        onMount={onMount}
        onChange={(next) => onChange(next ?? "")}
        loading={<span className="p-4 font-mono text-xs text-white/50">Loading editor…</span>}
        options={{
          automaticLayout: true,
          fontSize: FONT_BY_SETTING[settings.editorFontSize] ?? 13,
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
          fontLigatures: false,
          minimap: { enabled: false },
          wordWrap: settings.editorWordWrap ? "on" : "off",
          scrollBeyondLastLine: false,
          padding: { top: 12, bottom: 12 },
          tabSize: 2,
          insertSpaces: true,
          smoothScrolling: true,
          cursorBlinking: "smooth",
          renderWhitespace: "selection",
          scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
          ariaLabel: `Code editor, ${language}. Code is autosaved and never executed.`,
        }}
      />
    </div>
  );
}
