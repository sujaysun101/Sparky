import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildFileMap,
  buildTutorContext,
  languageFromPath,
  normalizeProjectPath,
  starterFile,
} from "../src/lib/file-map.ts";

test("language is derived from the file extension", () => {
  assert.equal(languageFromPath("src/app.tsx"), "typescript");
  assert.equal(languageFromPath("main.py"), "python");
  assert.equal(languageFromPath("styles/site.css"), "css");
  assert.equal(languageFromPath("README"), "plaintext");
});

test("project paths reject absolute, traversal and reserved paths", () => {
  assert.equal(normalizeProjectPath("src/app.ts"), "src/app.ts");
  assert.equal(normalizeProjectPath("src\\app.ts"), "src/app.ts");
  assert.equal(normalizeProjectPath("a//b.ts"), "a/b.ts");
  for (const bad of ["/etc/passwd", "C:/Windows/system32", "../secret.ts", "a/../../b.ts", "con.ts", ""]) {
    assert.throws(() => normalizeProjectPath(bad), bad);
  }
});

test("starter file matches the chosen language", () => {
  assert.equal(starterFile("Python").path, "main.py");
  assert.equal(starterFile("TypeScript").path, "main.ts");
  assert.equal(starterFile("React").path, "App.jsx");
  assert.match(starterFile("JavaScript").content, /expenses/);
});

test("file map resolves relative imports in both directions", () => {
  const map = buildFileMap([
    { path: "src/app.ts", content: "import { total } from './total';\nimport { helper } from './lib/util';\n" },
    { path: "src/total.ts", content: "export function total(values: number[]) { return values.length; }\n" },
    { path: "src/lib/util.ts", content: "export const helper = () => 1;\n" },
  ]);
  const app = map.find((entry) => entry.path === "src/app.ts");
  const total = map.find((entry) => entry.path === "src/total.ts");
  assert.deepEqual(app.imports, ["./total", "./lib/util"]);
  assert.deepEqual(total.importedBy, ["src/app.ts"]);
  assert.deepEqual(total.exports, ["total"]);
});

test("tutor context sends the file map plus direct imports only", () => {
  const files = [
    { path: "src/app.ts", content: "import { total } from './total';\nconsole.log(total([]));\n" },
    { path: "src/total.ts", content: "export function total(values: number[]) { return values.length; }\n" },
    { path: "src/unrelated.ts", content: "export const secret = 'do not send this body';\n" },
  ];
  const context = buildTutorContext(files, "src/app.ts");
  assert.equal(context.openFilePath, "src/app.ts");
  assert.deepEqual(context.fileMap.map((entry) => entry.path), ["src/app.ts", "src/total.ts", "src/unrelated.ts"]);
  assert.deepEqual(context.directImports.map((file) => file.path), ["src/total.ts"]);
  assert.ok(!context.directImports.some((file) => file.content.includes("secret")));
  assert.equal(context.omittedFiles, 0);
});

test("tutor context stays bounded for large projects", () => {
  const files = Array.from({ length: 40 }, (_, index) => ({
    path: `src/file-${index}.ts`,
    content: `export const value${index} = ${index};\n`.repeat(50),
  }));
  const context = buildTutorContext(files, "src/file-0.ts", { maxFileMapEntries: 5, maxContextChars: 4_000 });
  assert.ok(context.fileMap.length <= 5);
  assert.ok(context.omittedFiles >= 35);
});
