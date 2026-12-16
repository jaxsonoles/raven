/** Knowledge articles end with a "## Sources" list of `- [S1] Author. Year. Title. Journal. PMID: n. — type, size.` lines. */
export type SourceLine = { id: string; line: string };

export function splitSources(body: string): { prose: string; sources: SourceLine[] } {
  const at = body.search(/^## Sources\b.*$/m);
  if (at < 0) return { prose: body, sources: [] };
  const tail = body.slice(at);
  const sources = [...tail.matchAll(/^- \[(S\d+)\] (.+)$/gm)].map((m) => ({ id: m[1]!, line: m[2]!.trim() }));
  return { prose: body.slice(0, at).trimEnd(), sources };
}

/** The catalog's `doc` may be written as "supplements/creatine", "supplements/creatine.md" or "docs/supplements/creatine.md". */
export function docSlug(doc: string): string {
  return doc.trim().replace(/^\/+/, '').replace(/^(knowledge\/)?docs\//, '').replace(/\.md$/, '');
}

/** expo-router path for an article. Each segment is encoded, the slashes are kept. */
export function articleHref(doc: string): string {
  return `/library/${docSlug(doc).split('/').map(encodeURIComponent).join('/')}`;
}

export const pubmedUrl = (pmid: string) => `https://pubmed.ncbi.nlm.nih.gov/${pmid.replace(/\D/g, '')}/`;
