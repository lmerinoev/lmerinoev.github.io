# Lab kit

Eleven labs, several engineers, one instrument family. A lab is built only from the classes in
`labkit.css`, the buttons in `app.css`, and the design tokens. If a lab needs something that is not
here, add it to `labs/<name>.css` using tokens only, and keep it small.

## 1. The contract

```js
// labs/<name>.js   (optional sibling: labs/<name>.css, loaded automatically when present)
export const title = 'Loop stepper';          // optional, shown in the frame's title bar
export default function mount(root, props, ctx) {
  // root   an empty <div class="lab-body">. Build your DOM inside it. Never touch anything outside it.
  // props  the object from data-props on the placeholder ({} when absent). Validate and default every field.
  // ctx    { reducedMotion: boolean, onEvent(name, data) }
  root.innerHTML = `...`;
  return { destroy() { /* clear timers, observers, listeners on window or document */ } };
}
```

- The app builds the frame: title bar, the predict gate, the Reset control. Do not draw your own.
- `mount` runs after the learner dismisses the gate, so `root` is visible and has a width.
- Reset calls `destroy()` and then `mount()` again on an emptied `root`. Keep all state inside `mount`.
- `ctx.onEvent('done', { ... })` when the learner reaches the lab's point (optional; the app records it).
  `ctx.onEvent('step', {...})` is free-form and ignored today.
- No network. No `localStorage`. No imports outside `labs/`. No globals. A lab is one file under about 400 lines.
- `root` is a size container named `lab`. Use `@container lab (min-width: 44rem)` in your CSS, never a media query.

## 2. Testing a lab

Serve the directory (`python3 -m http.server 8765 --directory agents`) and open:

```
labs/_dev.html?lab=<name>&props=<url-encoded json>&theme=dark
labs/_dev.html?lab=loop&props=%7B%22mode%22%3A%22faults%22%7D
labs/_dev.html                      the kit demo: every primitive below, live (source: js/kitdemo.js)
```

Other switches: `&predict=<text>` (gate text; `&predict=` empty skips the gate), `&width=360` (frame width
in px, to check a phone inside a desktop window), `&as=app` (resolve the lab the way the app does, so a
missing lab shows the quiet note). The page has a theme switch and a width switch. It uses the same
`js/labhost.js` as the app, so what you see there is what the reader gets.

Check before handing in: 360px and 880px wide, both themes, keyboard only, with reduced motion on.

## 3. Rules

1. No raw colours. Only `var(--token)`. No `rgb()`, hex, named colours or `opacity` tricks to invent a tint.
2. The accent (`--mark`) means one thing: the element that holds control or the value just changed. On the
   light theme it is a fill under ink with an ink outline, never a line or text colour. Use `--accent-line`
   when the accent has to draw a line; the token switches by theme.
3. `--pass` and `--fail` are for outcomes only. State is never colour alone: add a word, a shape or a position.
4. No fixed pixel width over 320. Everything fits a 320px root. Wide tables go in `.lk-scroll`.
5. Every control is a native `button`, `input` or `label` and works from the keyboard. Targets are 44px (`--tap`).
6. Results that change go in an element with `aria-live="polite"` (use `.lk-status`). Give meters and plots a
   text alternative that updates (`role="img"` plus `aria-label`).
7. Respect `ctx.reducedMotion`: no auto-play, no smooth scrolling, no animated transitions that carry meaning.
   Durations come from `--t-fast`, `--t-base`, `--t-slow`, which are already 0 under reduced motion.
8. Numbers use tabular figures (the frame sets this) and a fixed number of decimals so columns do not jitter.
   Format with `toLocaleString('en-US')`. Units go in `.lk-unit`, outside the number.
9. Radius is 0 on frames and `--r-1` on controls. Round is reserved for nodes and the flowchart terminal.
   No shadows, gradients as decoration, emoji or pill badges. Sentence case everywhere.
10. When a press changes something off screen, scroll it into view (`block: 'nearest'`, smooth unless reduced motion).

## 4. Tokens a lab may use

Colour: `--paper` (panels) `--paper-inset` (the drawing field) `--paper-raised` (control bar) `--ink` `--ink-2`
`--ink-3` `--line` (decorative hairline) `--line-strong` (control outline) `--grid` `--mark` `--mark-soft`
`--on-mark` `--accent-line` `--hl-line` (highlighted row) `--pass` `--pass-wash` `--fail` `--fail-wash` `--focus`.
Type: `--font-ui` (default in a lab) `--font-text` (big values) `--font-code`; sizes `--fs-1` (12) `--fs-2` (13)
`--fs-3` (15, lab default) `--fs-4` (17) `--fs-5` (20) `--fs-6` (24) `--fs-7` (30); weights `--w-regular`
`--w-medium` `--w-bold`. Space: `--s-1` to `--s-7` (4, 8, 12, 16, 24, 32, 48px). Shape: `--r-1` `--r-node`
`--stroke` (1.5px) `--stroke-heavy` (2.5px) `--tap` (44px). Motion: `--t-fast` `--t-base` `--t-slow` `--ease`.
Layout: `--dock-clear` (height of the phone dock, used by the sticky control bar).

## 5. Classes

### Frame (built by the app; shown so you know what surrounds you)

```html
<div class="lab" data-lab="loop" data-state="live">
  <header class="lab-head"><h3><span>Lab 4.1</span>Loop stepper</h3><button class="lab-reset" type="button">Reset</button></header>
  <p class="lab-predict"><b>You predicted:</b> How many passes until the tests go green?</p>
  <div class="lab-body"> <!-- root --> </div>
</div>
```

Before the gate is dismissed the body is replaced by `.lab-gate` (question plus the button
"I have a number in mind"). A lab whose file is missing renders `data-state="missing"` with a one-line note.

### Layout

```html
<p class="lk-task"><b>Task:</b> make the failing test pass. <b>Done when:</b> the suite is green.</p>

<div class="lk-cols">                      <!-- one column; two from 44rem of lab width. Has its own padding -->
  <div class="lk-panel">...</div>          <!-- paper panel with a hairline frame -->
  <div class="lk-panel">
    <p class="lk-panel-head"><b>Trace</b><span class="lk-hint">newest last</span></p>
  </div>
  <div class="lk-panel lk-span-all">...</div>
</div>
```

`.lk-cols--wide-first` (3:2), `.lk-cols--narrow-first` (2:3). `.lk-pad` padding only. `.lk-stack` vertical
grid with a 16px gap (`.lk-stack--tight` 8px). `.lk-scroll` horizontal scroll box (add `tabindex="0"`,
`role="region"` and an `aria-label`). `.lk-label` small label. `.lk-hint` quiet help text. `.lk-mono` code face.

### Control row and sticky control bar

```html
<div class="lk-controls lk-controls--sticky">
  <p class="lk-status" role="status" aria-live="polite">Press <b>Step</b> to move one phase.</p>
  <button class="btn btn--primary" type="button">Step</button>
  <button class="btn" type="button" aria-pressed="false">Run</button>
  <button class="btn btn--quiet" type="button">Clear trace</button>
</div>
```

Put it last in `root`. `--sticky` pins it to the bottom of the viewport above the dock while the lab is on
screen. One primary button per lab. Disabled buttons use the `disabled` attribute (drawn dashed).
For parameter controls that are not actions, use a panel with `.lk-fields`:

```html
<div class="lk-fields">
  <div class="lk-field">...</div> <div class="lk-field">...</div>   <!-- auto-fit columns, 13rem minimum -->
</div>
```

### Slider with value readout

```html
<label class="lk-slider">
  <span class="lk-label">Per-step reliability p</span>
  <output>0.95</output>
  <input type="range" min="0.5" max="1" step="0.005" value="0.95" aria-describedby="hint-id">
  <span class="lk-scale" aria-hidden="true"><span>0.50</span><span>0.75</span><span>1.00</span></span>
</label>
```

Update the `output` on `input`. Set `aria-valuetext` when the raw value needs a unit ("95 percent").

### Stepper

```html
<div class="lk-field">
  <span class="lk-label" id="k-l">Attempts k</span>
  <div class="lk-stepper" role="group" aria-labelledby="k-l">
    <button type="button" data-step="down" aria-label="Fewer attempts">-</button>
    <output aria-live="polite">3</output>
    <button type="button" data-step="up" aria-label="More attempts">+</button>
  </div>
</div>
```

The glyphs are drawn by CSS from `data-step`; the text content is ignored. Disable a button at its bound.

### Segmented switch

```html
<div class="lk-field">
  <span class="lk-label" id="mode-l">Mode</span>
  <div class="lk-seg" role="radiogroup" aria-labelledby="mode-l">
    <label><input type="radio" name="loop-mode" value="watch" checked><span>Watch</span></label>
    <label><input type="radio" name="loop-mode" value="faults"><span>Faults</span></label>
    <label><input type="radio" name="loop-mode" value="verify"><span>Verify</span></label>
  </div>
</div>
```

Two to four options. Make `name` unique per lab instance (prefix it with a random id).

### Toggle

```html
<label class="lk-toggle">
  <input type="checkbox" role="switch" checked>
  <span class="lk-toggle-track" aria-hidden="true"></span>
  <span>Fresh verifier <span class="lk-toggle-state">on</span></span>
</label>
```

### Numeric readout

```html
<div class="lk-readouts">
  <div class="lk-readout"><span class="lk-label">P(task)</span><strong class="lk-value">0.358</strong><span class="lk-unit">of runs finish clean</span></div>
  <div class="lk-readout is-mark"><span class="lk-label">Cost</span><strong class="lk-value">$0.42</strong><span class="lk-unit">per accepted task</span></div>
</div>
```

`.lk-readouts` rules the cells like a title block. A single `.lk-readout` may stand alone inside a panel.
`.lk-value--s` is a smaller value. States: `.is-mark` (the value that just changed), `.is-pass`, `.is-fail`.

### Meter with segments and legend

```html
<div class="lk-panel" role="img" aria-label="Context window: 17,395 of 32,000 tokens used">
  <div class="lk-meter-head"><b>Context window</b><span>17,395 / 32,000 tokens</span></div>
  <div class="lk-meter-bar" aria-hidden="true">
    <span class="lk-meter-seg lk-sw--a" style="--w:13%"></span>
    <span class="lk-meter-seg lk-sw--b" style="--w:1%"></span>
    <span class="lk-meter-seg lk-sw--c" style="--w:38%"></span>
    <span class="lk-meter-seg lk-sw--mark" style="--w:2%"></span>
    <span class="lk-meter-limit" style="--at:80%"></span>      <!-- optional threshold -->
  </div>
  <div class="lk-meter-scale" aria-hidden="true"><span>0</span><span>8k</span><span>16k</span><span>24k</span><span>32k</span></div>
  <ul class="lk-key" aria-hidden="true">
    <li><i class="lk-sw--a"></i>system prompt</li><li><i class="lk-sw--b"></i>task</li>
    <li><i class="lk-sw--c"></i>history</li><li><i class="lk-sw--mark"></i>added this step</li>
  </ul>
</div>
```

Swatches, in order of use: `lk-sw--a` solid ink, `--b` hatched, `--c` mid tone, `--d` fine stripes,
`--mark` the accent (what just changed), `--pass`, `--fail`. Custom properties in `style` are allowed
for geometry (`--w`, `--at`, `--from`, `--to`, `--cols`). Nothing else goes in `style`.

### Flowchart box and wire

```html
<ol class="lk-flow lk-flow--loop" aria-label="The six phases of one pass">
  <li class="lk-flow-back" style="--from:0;--to:5" aria-hidden="true"><span>not done</span></li>
  <li class="lk-box is-done"><span class="lk-box-n">1</span><span class="lk-box-name">Assemble context</span><span class="lk-box-val">send 17,270 tokens</span></li>
  <li class="lk-box is-active"><span class="lk-box-n">2</span><span class="lk-box-name">Model proposes</span><span class="lk-box-val">run_tests()</span></li>
  <li class="lk-box is-fail"><span class="lk-box-n">3</span><span class="lk-box-name">Policy check</span><span class="lk-box-val">deny: network is off</span></li>
  <li class="lk-box"><span class="lk-box-n">4</span><span class="lk-box-name">Tool runs</span><span class="lk-box-val is-idle">tools[call.name](**args)</span></li>
  <li class="lk-box lk-box--terminal"><span class="lk-box-name">Done: stop and return</span></li>
</ol>
```

A wire and arrowhead are drawn between consecutive boxes. `.lk-flow--loop` reserves a gutter for
`.lk-flow-back`, the return wire from row `--to` up to row `--from` (0-based, counting boxes only);
`.is-live` inks it heavier while control travels back. `.lk-flow--row` lays the chain left to right once the lab
is 40rem wide. Box states: `.is-active` (holds control: the one accent fill), `.is-done`, `.is-fail`,
`.is-off` (dashed: disabled by a switch). `.lk-box--plain` drops the number column.

### Lane and timeline row

```html
<div class="lk-lanes" style="--cols:12" role="img" aria-label="Three agents over 12 ticks. Agent B reworks ticks 5 to 7.">
  <div class="lk-lane"><span class="lk-lane-name">Agent A</span><div class="lk-lane-track"><i class="lk-span" style="--from:0;--to:5">code</i></div></div>
  <div class="lk-lane"><span class="lk-lane-name">Agent B</span><div class="lk-lane-track">
    <i class="lk-span lk-sw--c" style="--from:1;--to:5">tests</i><i class="lk-span lk-sw--fail" style="--from:5;--to:7">rework</i>
    <span class="lk-cursor" style="--at:7"></span></div></div>
  <div class="lk-lane-axis" aria-hidden="true"><span></span><span><span>0</span><span>6</span><span>12</span></span></div>
</div>
```

`--cols` is the length of the time axis. A span runs from `--from` to `--to`. Spans take any swatch class.
`.lk-cursor` marks the current tick. Set `--lane-name` on `.lk-lanes` to widen the name column (default 5.5rem).

### Small data table

```html
<div class="lk-scroll" tabindex="0" role="region" aria-label="Results by configuration">
  <table class="lk-table">
    <caption>Results</caption>
    <thead><tr><th scope="col">Config</th><th scope="col" class="r">Tokens</th><th scope="col">Done</th></tr></thead>
    <tbody>
      <tr><th scope="row">1 agent</th><td class="r">41,200</td><td class="is-ok">yes</td></tr>
      <tr class="is-active"><th scope="row">3 agents</th><td class="r">152,900</td><td class="is-fail">no</td></tr>
    </tbody>
  </table>
</div>
```

Four columns or fewer. `.r` right-aligns numbers. `.wrap` lets one cell wrap. `tr.is-active` highlights a row.

### Trace list

```html
<ol class="lk-trace" aria-label="Trace">
  <li class="is-ok"><span class="lk-trace-n">1</span><span class="lk-trace-t">run_tests()</span><span class="lk-trace-v">+3,290</span></li>
  <li class="is-warn"><span class="lk-trace-n">2</span><span class="lk-trace-t">read_file("store.py") truncated</span><span class="lk-trace-v">+9,480</span></li>
  <li class="is-fail"><span class="lk-trace-n">3</span><span class="lk-trace-t">shell("pip install regex") denied</span><span class="lk-trace-v">+125</span></li>
  <li class="is-active"><span class="lk-trace-n">4</span><span class="lk-trace-t">edit_file("store.py")</span><span class="lk-trace-v">+540</span></li>
</ol>
<p class="lk-trace-empty">No steps yet. Each step adds a row.</p>
```

Monospace rows: mark, step number, text, right-aligned value. States draw a different mark shape as well as
a colour: `.is-ok` solid square, `.is-warn` half square, `.is-fail` diamond, `.is-active` accent row.
Say the state in the text too ("denied", "truncated"). Put it in a `.lk-panel` (optionally `.lk-scroll`).

### Inline note

```html
<p class="lk-note"><b>Notice.</b> The window only grows.</p>
<p class="lk-note lk-note--fail"><b>Collision.</b> Two agents edited store.py.</p>
<p class="lk-note lk-note--pass"><b>Caught.</b> The verifier rejected the false done.</p>
<p class="lk-note lk-note--mark">The marked cell is the case in the text.</p>
```

### Plot (inline SVG)

```html
<svg class="lk-plot" viewBox="0 0 320 180" role="img" aria-label="P(task) falls from 1 to 0.36 as n goes from 0 to 20">
  <path class="lk-grid" d="M36 20H310M36 80H310"/>
  <path class="lk-axis" d="M36 10V150H310"/>
  <text class="lk-tick" x="30" y="24" text-anchor="end">1.0</text>
  <text class="lk-plot-label" x="310" y="172" text-anchor="end">steps n</text>
  <path class="lk-fill" d="..."/>                 <!-- area under a series -->
  <path class="lk-series" d="..."/>               <!-- primary line -->
  <path class="lk-series lk-series--2" d="..."/>  <!-- comparison line, dashed -->
  <path class="lk-ref" d="M36 60H310"/>           <!-- reference level, dotted -->
  <circle class="lk-marker" cx="180" cy="96" r="5"/>   <!-- the current value: the accent -->
</svg>
```

Draw at a `viewBox` width of 320 so lettering stays 12px on a phone; the SVG scales up on wide labs.
Strokes do not scale. Series: `.lk-series` ink, `--2` dashed, `--3` dotted, `--pass`, `--fail`. Lines are
told apart by dash as well as colour. The accent never draws a series; it marks the current point
(`.lk-marker`), fills the region under discussion (`.lk-fill--mark`) or one bar (`.lk-bar--mark`).
Also: `.lk-bar`, `.lk-bar--2`, `.lk-marker--solid`, `.lk-marker--open`, `.lk-whisker` (interval bars),
`.lk-plot-label--strong`.

### Buttons (from app.css)

`.btn` (secondary, outlined), `.btn btn--primary` (ink fill), `.btn btn--quiet` (text only). 48px tall.
