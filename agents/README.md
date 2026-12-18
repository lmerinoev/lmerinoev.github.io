# The Agent Stack

An interactive course on engineering AI agents and multi-agent systems. 18 modules, 11 labs, tested companion
code, offline PWA. Served at `/agents/`. Unlisted (`noindex`), like the other standalone PWAs in this repo.

## Layout

| Path | What |
|---|---|
| `index.html`, `app.css`, `labkit.css`, `js/` | The app. Plain ES modules on GitHub's Primer design system. |
| `vendor/` | Primer CSS, Primer primitives, view-components CSS, github-markdown-css (MIT). See `vendor/README.md`. |
| `labs/` | One ES module per lab. `labs/_dev.html?lab=<name>` is a bench for one lab. |
| `content/` | Generated. Compiled modules, `course.json`, `search.json`, and the colophon. |
| `companion/` | Runnable Python: the `shortlink` service, 30 issues with checkers, a minimal harness, an eval runner. `python3 check.py` runs everything. |
| `_src/` | Lesson sources, one HTML file per module. Format: `_src/AUTHORING.md`. Not served. |
| `_build/` | Build, linter and tests. Not served. |
| `sw.js` | Generated service worker. Precaches the whole course. |

## Change a lesson

    cd agents/_build
    npm install            # once: cheerio, temml
    node build.mjs         # lint, typeset math, number citations, write content/ and sw.js

A lint error fails the build. The linter enforces the site's writing style and the course's sourcing rules.

## Test

    python3 -m http.server 8765 --directory agents &
    cd agents/_build
    node test-app.mjs                      # every page, three widths, both themes, offline
    node test-a11y.mjs                     # axe-core, WCAG 2.2 AA, every page
    for t in test-lab-*.mjs; do node $t; done
    (cd ../companion && python3 check.py)

The browser tests expect Playwright and Chrome (paths are set at the top of each test file).

## How it was made

See "How this course was built" inside the app (`#/colophon`).
