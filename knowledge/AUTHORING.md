# Writing a knowledge doc

These docs are the retrieval corpus for Raven's coach. A section is retrieved
**on its own**, without the rest of the doc, and turned into advice that a real
person follows. Write accordingly.

## Format

```markdown
---
title: Creatine monohydrate
category: supplements
tags: [creatine, strength, lean-mass, cognition, loading]
summary: One or two sentences that answer the topic's main question.
last_reviewed: 2026-12-15
---

# Creatine monohydrate

## Bottom line
- The 3-7 things to actually do, with numbers. Each with a grade and citation. [Strong] [S1, S2]

## <Self-contained, question-shaped or specific heading>
...

## What people get wrong
## Who should be careful
## Sources
- [S1] Morton RW et al. 2018. A systematic review, meta-analysis and ... Br J Sports Med. PMID: 28698222. — Meta-analysis, 49 RCTs, n=1863.
```

- Each `##` section: 100-450 words (hard max 650), understandable alone. Name the
  subject in the text ("Creatine does X", never "It does X") because the reader
  will not see the heading above it.
- 1,500-3,500 words per doc. Dense and specific, no filler.
- Give both metric and US units where a person would act on the number.
- Separate **what studies found** from **what to do**. Give effect sizes in plain
  units ("about 1.4 kg more lean mass over 4-12 weeks"), not just "significant".
- State who was studied when it matters (untrained, older, female, deficient).

## Evidence grades

Put one after each claim that drives advice:

- `[Strong]` consistent meta-analyses of RCTs or major consensus positions
- `[Moderate]` several RCTs, or a meta-analysis with real heterogeneity
- `[Limited]` few, small or short trials; or good observational data only
- `[Weak]` animal, in-vitro, mechanistic, or a single small trial
- `[Expert opinion]` a named expert's advice without direct trial support

## Sources: the rules that matter most

1. **Never cite from memory.** Every paper must be opened this session with
   `python3 tools/pubmed.py get <PMID>` and must actually support the sentence.
   If the abstract doesn't contain the number, use `fulltext` or drop the number.
2. Prefer recent meta-analyses, systematic reviews, position stands and
   government/medical bodies (NIH ODS, ACSM, ISSN, EFSA, AASM). Then key RCTs.
3. Podcasts and blogs show **what an expert said**, not that it is true. Cite
   them by URL you opened, and grade the underlying claim by its trials.
4. Report null results, conflicts between studies, and industry funding when the
   paper or a reliable source states it.
5. Source line: `- [S1] First-author et al. Year. Exact title. Journal. PMID: n. — type, size.`
   Non-papers: `- [S2] Organisation. Page title. https://… (accessed 2026-12-15).`
6. `python3 tools/check_docs.py <file>` must pass.

Paraphrase; don't copy passages from sources.
