# update-guard

[![test](https://github.com/barthicus/update-guard/actions/workflows/test.yml/badge.svg)](https://github.com/barthicus/update-guard/actions/workflows/test.yml)

Compares a site before and after a dependency update and says, in plain English, what changed: "heading “Our team”: font size: 32px → 40px".
Use it to review dependency updates, or as the check that decides whether they can be merged automatically.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/report-dark.png">
  <img src="docs/report-light.png" alt="Report for an example site: changes found, one page checked at three widths, four differences, the first shown with before and after pictures">
</picture>

## Command line

Needs Node.js 22 or newer and Google Chrome.

    git clone https://github.com/barthicus/update-guard.git
    cd update-guard
    npm ci --omit=dev
    node bin/update-guard.mjs --before <dir|url> --after <dir|url> [--config file.json] [--out report] [--name "Astro 7.4.13"]

Exit code: 0 nothing changed, 1 differences a person should look at, 2 the site is broken (or the tool failed).
Writes to the `--out` folder: `index.html`, the full report in one self-contained file (verdict, the pages and widths
checked, each difference with before/after pictures, light and dark); `mail.html`, a short version for e-mail (verdict,
the number of differences per page and width, a `<!--note-->` slot for your own text and links, inline styles only);
`report.md` for a run summary, and `report.json`.

## Settings

Every project keeps its own in `.github/update-guard.json`. All of them are optional; a misspelt one is an error.

| Setting | Default | What |
| --- | --- | --- |
| `pages` | `"all"` | `"all"` pages; `"layouts"`: one page per layout, the fewest pages that together contain every building block (an element with its classes, inside its parent), so ten posts of one template cost one page; or a list: `["/", "/work/"]`. Pages come from the build folder, or from `sitemap-index.xml` / `sitemap.xml` of a live address. |
| `exclude` | `[]` | Pages to leave out, `*` is anything: `["/drafts/*"]` |
| `widths` | `[360, 768, 1440]` | Screen widths in px |
| `mask` | `[]` | CSS selectors to hide (a map, an ad) |
| `checks` | `{}` | Severity per check: `error`, `warning` or `off`, e.g. `{ "cls": "error", "link": "off" }` |
| `ignore` | `[]` | Known exceptions: `{ "page": "/contact/", "check": "pixels", "element": "Map", "why": "live map" }` |
| `clsRise` | `0.02` | Rise of CLS worth reporting |
| `tolerance` | `2` | Movement or resize in px worth reporting |
| `concurrency` | `4` | Pages captured at once |
| `blockExternal` | `true` | Block requests to other sites (analytics, embeds) |
| `locale`, `height`, `timeout`, `headers`, `storageState` | | Browser language, window height, page timeout (ms), request headers, file with a signed-in session |

Checks: `page`, `fatal`, `js`, `console`, `resource`, `massive`, `font`, `style`, `layout`, `move`, `size`, `gone`, `new`, `text`, `link`, `image`,
`pixels`, `overflow`, `cls`. `src/config.mjs` says what each one covers.

## GitHub Action

    - uses: barthicus/update-guard@<commit>
      with:
        before: before/dist
        after: after/dist
        config: after/.github/update-guard.json
        fail-on: warning   # or error, or never (report only)

The report goes to the run's summary, with a link that opens the page with pictures straight in the browser (an
unzipped artifact, kept 90 days). Outputs: `status`, `report-url`, `report-dir`. The old and the new version must be there already: either built earlier in
the job or deployed somewhere the job can reach.

## How it works

Every page is captured as a screenshot plus a tree of its elements (position, styles, text, pictures). Elements of the two versions
are paired, changes are traced to their cause (a bigger heading is reported, the things it pushes down are not), and pixels are compared where the
element tree sees nothing. A page with findings is captured twice more: differences that the old version has with itself, or that do not repeat, are dropped.

Not covered: hover and other interactions, animations and video content, pages behind a login without `storageState`, other browsers than Chrome.

Tests: `npm test` (needs Google Chrome).

## License

[MIT](LICENSE)
