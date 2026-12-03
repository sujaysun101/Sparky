import { test } from "node:test";
import assert from "node:assert/strict";
import { conceptSlug, normalizeConceptName } from "../src/lib/concepts.ts";

test("concept names normalize whitespace", () => {
  assert.equal(normalizeConceptName("  Hash   Maps "), "Hash Maps");
});

test("concept slugs are stable and readable", () => {
  assert.equal(conceptSlug("Objects & arrays"), "objects-and-arrays");
  assert.equal(conceptSlug("C++ pointers"), "c-plus-plus-pointers");
  assert.equal(conceptSlug("C# basics"), "c-sharp-basics");
  assert.equal(conceptSlug("  Hash Maps  "), "hash-maps");
  assert.equal(conceptSlug("Résumé parsing"), "resume-parsing");
});

test("empty or symbol-only names still produce a key", () => {
  assert.equal(conceptSlug(""), "concept");
  assert.equal(conceptSlug("!!!"), "concept");
});

test("slugs stay within the database limit and never end with a hyphen", () => {
  const slug = conceptSlug("A".repeat(200));
  assert.ok(slug.length <= 80);
  assert.ok(!slug.endsWith("-"));
});
