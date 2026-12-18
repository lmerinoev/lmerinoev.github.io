# Authoring a module

One module is one file: `agents/_src/mNN.html`. The build (`agents/_build/build.mjs`) lints it,
typesets the math, numbers the citations, highlights the code and writes `agents/content/mNN.html`
plus `agents/content/course.json`. A lint error fails the build. Run:

    cd /home/claude/lmerinoev.github.io/agents/_build && node build.mjs --only mNN

The file has two parts: one JSON block, then `<section>` elements. Nothing else at top level.

## 1. The JSON block

```html
<script type="application/json" id="module">
{
  "id": "m09",
  "n": 9,
  "part": 3,
  "title": "When a second agent pays for itself",
  "subtitle": "Separate context windows, and what they cost",
  "summary": "One or two sentences shown on the course map.",
  "capability": "Decide whether a second context window is worth its tokens, and say what comparison would prove it.",
  "objectives": ["Explain ...", "Compute ...", "Choose ..."],
  "takeaways": ["Short, exact, standalone statements.", "..."],
  "quiz": [
    { "q": "Question text.", "options": ["A", "B", "C", "D"], "answer": 2, "why": "Why the right answer is right and the best wrong one is wrong." },
    { "q": "A question that depends on a 2026 price or version.", "options": ["A", "B", "C", "D"], "answer": 0, "why": "...", "dated": true }
  ],
  "cards": [ { "front": "A question, not a bare term", "back": "Answer in one or two sentences." } ],
  "exercise": {
    "title": "Short imperative title",
    "phone": "A 5 minute thinking task the learner answers in a text box on a phone. One concrete question about the shortlink agent.",
    "desk": {
      "brief": "What to build at a laptop and why, 2 to 4 sentences. Uses the companion code where it can.",
      "steps": ["...", "...", "..."],
      "deliverable": "What you have at the end.",
      "rubric": ["How to judge your own result.", "..."]
    },
    "transfer": "One question that applies the module to the learner's own system. The answer is saved to their notes."
  },
  "glossary": [ { "term": "harness", "def": "One precise sentence." } ],
  "sources": [
    { "id": "anthropic-bea", "title": "Building Effective Agents", "by": "Anthropic", "date": "2024-12", "url": "https://...", "kind": "primary" }
  ]
}
</script>
```

Rules the linter enforces:
- `capability`: one sentence starting with a verb, the single thing the learner can do afterwards. The desk exercise must test it.
- `objectives`: 3 or 4. `takeaways`: 4 to 7. `quiz`: 5 to 7, exactly 4 options each, `answer` is the 0-based index,
  and the correct answers must be spread across indices. `cards`: 6 to 8, fronts phrased as questions. `glossary`: 4 to 10.
  `sources`: at least 6.
- `"dated": true` on any quiz item or card whose answer depends on a model version, price, product or benchmark score.
  Dated items are kept out of spaced review. Prefer durable items; at most 2 dated quiz items and 2 dated cards per module.
- At least 2 quiz items must require a computation or a judgment on a short scenario, not recall of a definition.
- Source `kind` is one of `primary`, `secondary`, `report` (one practitioner's account), `weak`.
  Every source must be cited at least once in the body. Every citation must resolve.
- Strings in the JSON may contain inline HTML (`<code>`, `<em>`, `<span class="tex">`) but no block elements.
- `answer`, `n`, `part` are numbers. Valid JSON only: double quotes, no trailing commas, no comments.

## 2. Sections

```html
<section id="why" data-title="Why split the work at all">
  ...
</section>
```

5 to 7 sections. `id` is lowercase letters, digits and hyphens, unique in the module. The section is the unit of
study: a learner reads one on a phone in about five minutes. Each section is 250 to 550 words (the linter warns over
600 and fails over 800), opens with its main claim, and should end with a check question when it taught something
testable. Target 1,700 to 2,600 words of prose per module. Use the `shortlink` running example in at least one section.

For each formula: state the assumptions, show one fully worked number, then (in a check or the quiz) ask for a second
number the learner computes alone.

### Elements you may use inside a section

Prose: `<p>`, `<ul>`, `<ol>`, `<li>`, `<strong>`, `<em>`, `<code>`, `<h3>` (sub-heading), `<table>` (keep to 4 columns
or fewer; wrap in `<div class="table">`), `<a href="https://...">`.

Citation. Put it after the claim it supports. The build replaces it with a numbered link:

    <cite data-s="anthropic-bea"></cite>          one source
    <cite data-s="anthropic-bea mast"></cite>     two sources

Glossary term, first use only: `<dfn>harness</dfn>` (must match a `term` in some module's glossary).

Cross reference to another module: `<a class="xref" data-m="m11">Module 11</a>`.

Math. Write TeX. The build typesets it with KaTeX. Do not write Unicode math by hand.

    inline:  <span class="tex">p^n</span>
    display: <div class="tex">P(\text{caught}) = 1 - (1-q)^k</div>

Callouts. Five kinds, each with a job:

    <aside class="callout" data-kind="key" data-title="Optional title">  the one idea to keep
    <aside class="callout" data-kind="math">        a derivation or worked number
    <aside class="callout" data-kind="hype">        a term or claim checked against evidence
    <aside class="callout" data-kind="field">       one practitioner's report, attributed and dated
    <aside class="callout" data-kind="pitfall">     a specific way this goes wrong

A callout contains `<p>` elements (and optionally a list or a `tex` block). At most 7 callouts per module.
A `field` callout must contain a citation.

Code. Escape `<` and `&`. Languages: python, js, bash, json, yaml, text, md.

    <pre class="code" data-lang="python" data-caption="A loop with a step budget."><code>def agent(task): ...</code></pre>

Lines must be 72 characters or fewer (phones). Code must be correct and minimal.

Figure. An inline SVG diagram you draw yourself.

    <figure class="fig" data-caption="What the caption says.">
      <svg viewBox="0 0 640 320" role="img" aria-label="Describe the diagram for a screen reader"> ... </svg>
    </figure>

SVG rules: `viewBox` width 640. Use only these classes for styling so themes work, never hard-coded colours:
`ln` (stroke line), `ln2` (secondary, lighter line), `ln-accent` (accent stroke), `fill-surface` (box fill),
`fill-accent` (accent fill), `tx` (text), `tx2` (secondary text), `tx-mono` (monospace label), `dash` (dashed stroke).
Arrowheads: use `marker-end="url(#arr)"`; the app defines markers `arr` and `arr-accent` globally.
Text in figures at 14px or larger (in viewBox units) so it stays legible when the figure is 340px wide.
Keep figures simple: boxes, arrows, labels. One or two figures per module.

Check question, inline, right after the idea it tests (3 to 6 per module, ideally one per section):

    <div class="check" data-answer="2">
      <p class="q">Question?</p>
      <ol><li>Option</li><li>Option</li><li>Option</li><li>Option</li></ol>
      <p class="why">Why the answer is right.</p>
    </div>

`data-answer` is the 0-based index of the correct `<li>`.

Lab. An interactive widget from the catalog below. Introduce it in the paragraph before. `data-predict` is required:
a question the learner must answer for themselves before touching the controls. Say what to notice in the paragraph after.

    <div class="lab" data-lab="reliability" data-props='{"p":0.95,"n":20}'
         data-predict="At 95% per step, what fraction of 20-step runs finish clean? Commit to a number first."></div>

Short quotation (at most one per source, under 15 words), attributed with a citation:

    <q>the quoted words</q> <cite data-s="src-id"></cite>

Do not use `<blockquote>`, `<img>`, `<script>` (other than the JSON block), `<style>`, inline `style=`,
`<h1>`, `<h2>`, `<br>`, iframes, or any class not listed here.

## Lab catalog

Scenarios come from the `shortlink` running example. Props are optional; use the ones the syllabus gives your module.

| name | what it does | props |
|---|---|---|
| `ladder` | Pattern picker. Answer a few questions about a task; get the lowest rung that fits (no model, single call, chain, router, parallel, orchestrator-workers, evaluator-optimizer, agent loop, multi-agent) and the reason. | `{}` |
| `loop` | One agent run on issue #3, stepped a phase at a time: assemble context, model proposes, policy check, tool runs, observation appended, evaluate, stop or continue. Shows transcript, raw request size, tokens and dollars per step, stop reason. Modes: `watch` (just step through), `faults` (inject tool timeout, malformed arguments, 429, policy denial), `verify` (toggle the verify hook and see a false "done" caught). | `{"scenario":"fix-test","mode":"watch"}` |
| `context` | Context budget composer: system prompt, tool definitions, skills, history, tool results, retrieved files against a window. Toggles: compaction, tool-result clearing, subagent isolation, prompt caching. Shows tokens and dollars per turn and over a run. `focus` opens it on the tool-definition cost view or the cost view. | `{"window":200000,"focus":"tools"}` |
| `reliability` | Two panels. Chain: per-step p and n steps give p^n and the curve. Retry: per-attempt p, cap k, evaluator false-accept a and false-reject b, share of unsolvable tasks; shows completion rate, precision of "done", expected attempts and cost. | `{"p":0.95,"n":20,"a":0,"k":1}` |
| `brief` | Brief builder. Fields: objective, output format, tools and sources, boundaries, done criterion. For each empty field it shows the failure a worker produces without it, then assembles a brief to copy. Presets: `issue7`, `subagent`, `blank`. | `{"preset":"issue7"}` |
| `team` | Team simulator on issue #7. Controls: number of agents, brief quality, file ownership, isolated workspaces, claim policy, fresh verifier, token budget. Shows lanes over time, collisions, rework, tokens, wall-clock, result, against the single-agent baseline at the same tokens. Presets: `single-vs-chaos`, `structured`. | `{"preset":"single-vs-chaos"}` |
| `council` | Reviewer ensemble under a shared blind spot. k reviewers, catch rate q, shared blind-spot share s; option to swap one reviewer for one outside the blind spot. Shows P(caught), the 1-s ceiling, and majority-vote accuracy under latent difficulty. | `{"k":3,"q":0.5,"s":0.3}` |
| `graph` | Graph runner for the shortlink flow: triage, fix, review, merge, with a conditional edge and an approval edge. Step through, watch typed state change, inject a crash, then resume from checkpoint with and without idempotency (the duplicate side effect appears) or restart. | `{"scenario":"shortlink"}` |
| `evalstats` | Eval statistics. Mode `interval`: enter or draw passes out of n; see Wald and Wilson intervals. Mode `compare`: two agents, n tasks, correlation; unpaired vs paired SE, z, and tasks needed to detect the gap. Also pass@k vs pass^k with a mix of easy and hard tasks. | `{"p":0.7,"n":20,"mode":"interval"}` |
| `trifecta` | Three switches on an agent design (private data, untrusted content, external communication) plus defences. Traces issue #19's injected text to the exfiltration call and shows which control breaks the path. | `{}` |
| `postmortem` | Trace viewer with three recorded failed runs (runaway loop, duplicate side effect after a retry, verifier false accept), each with a cost column. Find the first bad step, name the missing control, choose the alert. `focus:"alerts"` opens on the alert step. | `{}` |

## Writing rules (linted)

See `/home/claude/work/CHARTER.md`. The linter rejects: em dashes and en dashes in prose; the banned-word list;
paragraphs over 5 sentences; quotes of 15 words or more; a second quote from one source; missing citations in
`field` callouts; unknown labs; unknown classes; code lines over 72 characters; hard-coded colours in SVG.
