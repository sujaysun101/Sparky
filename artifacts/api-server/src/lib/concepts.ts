// Stable concept identity. Concepts currently arrive as free text inside
// tasks.concepts; mastery, debt and course nodes need a durable key.
export function normalizeConceptName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

export function conceptSlug(name: string): string {
  const slug = normalizeConceptName(name)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/\+/g, " plus ")
    .replace(/#/g, " sharp ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return slug || "concept";
}
