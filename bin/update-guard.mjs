#!/usr/bin/env node
// update-guard --before <dir|url> --after <dir|url> [--config update-guard.json] [--out report] [--name "Astro 7.4.13"]
// Exit code: 0 nothing changed, 1 differences to look at, 2 the site is broken (or the tool itself failed).
import { parseArgs } from 'node:util'
import { loadConfig, selectPages } from '../src/config.mjs'
import { launch } from '../src/capture.mjs'
import { guard } from '../src/compare.mjs'
import { toMarkdown, writeReport } from '../src/report.mjs'
import { listPages, serve } from '../src/serve.mjs'

const { values: v } = parseArgs({ options: { before: { type: 'string' }, after: { type: 'string' }, config: { type: 'string' }, out: { type: 'string', default: 'report' }, name: { type: 'string', default: '' } } })
if (!v.before || !v.after) {
	console.error('Usage: update-guard --before <dir|url> --after <dir|url> [--config file.json] [--out dir] [--name text]')
	process.exit(2)
}
try {
	const isUrl = s => /^https?:/.test(s)
	const config = loadConfig(v.config)
	config.pages = selectPages(config, isUrl(v.before) ? null : listPages(v.before))
	const open = async s => (isUrl(s) ? { origin: new URL(s).origin, close() {} } : serve(s))
	const [b, a] = [await open(v.before), await open(v.after)]
	const browser = await launch()
	const result = await guard(browser, b.origin, a.origin, config)
	await browser.close()
	b.close()
	a.close()
	writeReport(v.out, result, result.before, result.after, v.name)
	console.log(toMarkdown(result, v.name))
	console.error(`Checked: ${config.pages.join(', ')} at ${config.widths.join(', ')} px; views measured again: ${result.remeasured}`)
	process.exitCode = { ok: 0, warning: 1, error: 2 }[result.status]
} catch (e) {
	console.error(`update-guard failed: ${e.message}`)
	process.exitCode = 2
}
