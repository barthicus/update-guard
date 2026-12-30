![update-guard: know what a dependency update changed on your site](docs/banner.png)

# update-guard

[![test](https://github.com/barthicus/update-guard/actions/workflows/test.yml/badge.svg)](https://github.com/barthicus/update-guard/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Did that dependency update break anything on your site?** update-guard opens the old and the new version in Chrome, compares them page by page, and tells you in plain English what changed.

Dependabot opens a pull request, the build passes, and you still don't know whether the site looks the same. Instead of clicking through it yourself, you get a list like this:

> 🟡 **heading “Our team”:** font size: 32px → 40px
>
> 🟡 **link “Start a project”:** corner radius: 8px → 0px

...and a report with before and after pictures:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/report-dark.png">
  <img src="docs/report-light.png" alt="Report for an example site: changes found, one page checked at three widths, four differences, the first shown with before and after pictures">
</picture>

## Why use it

- **Tells you what changed, not just where.** You read “font size: 32px → 40px” instead of hunting for highlighted pixels.
- **Shows the cause, not the consequences.** If a bigger heading pushes the rest of the page down, you hear about the heading.
- **Few false alarms.** Every difference is measured again, so one-off glitches are dropped.
- **More than looks.** It also catches JavaScript errors, files that fail to load, broken images, changed links and layout shift.
- **Nothing to maintain.** There are no test scripts to write and no reference screenshots to store.

## Quick start

You need [Node.js](https://nodejs.org) 22 or newer, Google Chrome, and two versions of your site: build folders or web addresses.

```bash
npx github:barthicus/update-guard --before old/dist --after new/dist
```

The result is printed in the terminal, and the full report is saved as `report/index.html`.

| Option | What it does |
| --- | --- |
| `--before`, `--after` | The old and the new version: a build folder or an address (required) |
| `--config` | [Settings file](#settings) |
| `--out` | Folder for the report, `report` by default |
| `--name` | Title of the report, e.g. `"Astro 7.4.13"` |

<details>
<summary><b>Exit codes and report files</b></summary>

| Exit code | Meaning |
| :-: | --- |
| `0` | ✅ Nothing changed |
| `1` | 🟡 There are differences to look at |
| `2` | 🔴 The site is broken, or the tool itself failed |

| File | What it is |
| --- | --- |
| `index.html` | The full report in one file, with pictures, in light and dark |
| `mail.html` | A short version for e-mail, with a `<!--note-->` slot for your own text |
| `report.md` | A summary in Markdown |
| `report.json` | The same data for scripts |

</details>

## GitHub Action

This workflow checks every pull request against its target branch. Change the build commands and `dist` to match your project:

```yaml
name: Update guard
on: pull_request
permissions:
  contents: read

jobs:
  compare:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with: { ref: "${{ github.base_ref }}", path: before }
      - uses: actions/checkout@v7
        with: { path: after }
      - uses: actions/setup-node@v7
        with: { node-version: 24 }

      - run: npm ci && npm run build
        working-directory: before
      - run: npm ci && npm run build
        working-directory: after

      - uses: barthicus/update-guard@v0.6.3
        with:
          before: before/dist
          after: after/dist
```

The summary of the run shows the result and links to the report with pictures, which is kept for 90 days. If your host builds previews, skip the builds and pass the two addresses instead.

<details>
<summary><b>Inputs and outputs</b></summary>

| Input | Default | What it does |
| --- | --- | --- |
| `before`, `after` | required | The old and the new version: a build folder or an address |
| `config` | none | Path to the [settings file](#settings) |
| `name` | none | Title of the report |
| `fail-on` | `warning` | When the job fails: `warning` (any difference), `error` (the site is broken) or `never` |
| `artifact` | `update-guard-report` | Name of the report file |

| Output | What it is |
| --- | --- |
| `status` | `ok`, `warning` or `error` |
| `report-url` | Link to the report with pictures |
| `report-dir` | Folder with all the report files |

</details>

## Settings

You can start without any. To change something, create a JSON file, for example `.github/update-guard.json`, and pass it as `config`:

```json
{
  "pages": "layouts",
  "exclude": ["/drafts/*"],
  "mask": [".map"],
  "checks": { "cls": "error", "link": "off" }
}
```

| Setting | Default | What it does |
| --- | --- | --- |
| `pages` | `"all"` | Which pages to check: `"all"`, `"layouts"` (as few pages as cover every layout, so ten posts of one template count as one) or a list such as `["/", "/work/"]` |
| `exclude` | `[]` | Pages to leave out; `*` matches anything |
| `widths` | `[360, 768, 1440]` | Screen widths in pixels |
| `mask` | `[]` | CSS selectors of elements to hide, such as a map or an ad |
| `checks` | `{}` | How serious each [check](#what-it-checks) is: `error`, `warning` or `off` |
| `ignore` | `[]` | Known exceptions, e.g. `{ "page": "/contact/", "check": "pixels", "element": "Map", "why": "live map" }` |

<details>
<summary><b>More settings</b></summary>

| Setting | Default | What it does |
| --- | --- | --- |
| `clsRise` | `0.02` | Smallest rise in layout shift (CLS) to report |
| `tolerance` | `2` | Smallest move or resize to report, in pixels |
| `concurrency` | `4` | Pages opened at the same time |
| `blockExternal` | `true` | Block requests to other sites, such as analytics and embeds |
| `locale` | `"en-US"` | Browser language |
| `height` | `900` | Window height in pixels |
| `timeout` | `30000` | Time limit for a page, in milliseconds |
| `headers` | none | Extra request headers |
| `storageState` | none | File with a signed-in Playwright session, for pages behind a login |

</details>

Pages are found in the build folder, or through the sitemap (`sitemap-index.xml` or `sitemap.xml`) of a live site. A misspelt setting is an error, so a typo never switches a check off unnoticed.

## What it checks

| Area | Checks |
| --- | --- |
| **The page works** | `page` opens, `fatal` finishes loading, `js` and `console` errors, `resource` files that fail to load |
| **Look** | `font`, `style` (colors, corners, shadows), `layout` (margins, grid, position), `massive` (most of the page restyled), `pixels` (anything else that looks different) |
| **Elements** | `move`, `size`, `gone`, `new` |
| **Content** | `text`, `link`, `image` |
| **Layout problems** | `overflow` (wider than the screen), `cls` (layout shift while loading) |

**Not covered:** hover and other interactions, animations, video, and browsers other than Chrome.

## How it works

1. **Capture.** Every page is opened in both versions at every width. The tool saves a screenshot and the position, styles and text of each element.
2. **Compare.** Elements of the two versions are paired, and each change is traced to its cause. Pixels are compared too, for anything the elements don't explain.
3. **Confirm.** Pages with differences are opened again. A difference that doesn't repeat, or that the old version also has when compared with itself, is dropped. An error that shows up only sometimes is kept as a warning.

## Development

```bash
git clone https://github.com/barthicus/update-guard.git
cd update-guard
npm ci
npm test
```

The tests run in Google Chrome and take a few minutes.

## License

[MIT](LICENSE)
