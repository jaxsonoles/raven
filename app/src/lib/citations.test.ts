import { describe, expect, it } from 'vitest';

import { articleHref, docSlug, pubmedUrl, splitSources } from './citations';

describe('splitSources', () => {
  it('splits prose from the source list', () => {
    const body = '# Creatine\n\nIt works [S1].\n\n## Sources\n- [S1] Morton RW et al. 2018. Title. BJSM. PMID: 28698222. — Meta-analysis.\n- [S2] Other. PMID: 1.\n';
    const { prose, sources } = splitSources(body);
    expect(prose).toBe('# Creatine\n\nIt works [S1].');
    expect(sources).toEqual([
      { id: 'S1', line: 'Morton RW et al. 2018. Title. BJSM. PMID: 28698222. — Meta-analysis.' },
      { id: 'S2', line: 'Other. PMID: 1.' },
    ]);
  });
  it('keeps everything when there is no source list', () => {
    expect(splitSources('# A\n\nText')).toEqual({ prose: '# A\n\nText', sources: [] });
  });
});

describe('docSlug', () => {
  it('accepts the shapes the catalog uses', () => {
    expect(docSlug('supplements/creatine')).toBe('supplements/creatine');
    expect(docSlug('supplements/creatine.md')).toBe('supplements/creatine');
    expect(docSlug('docs/supplements/creatine.md')).toBe('supplements/creatine');
    expect(articleHref('knowledge/docs/a b/c.md')).toBe('/library/a%20b/c');
  });
  it('builds PubMed links', () => {
    expect(pubmedUrl('PMID: 123')).toBe('https://pubmed.ncbi.nlm.nih.gov/123/');
  });
});
