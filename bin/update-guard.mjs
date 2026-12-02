#!/usr/bin/env node
// update-guard --before <dir|url> --after <dir|url> [--config update-guard.json] [--out report] [--name "Astro 7.4.13"]
// Exit code: 0 nothing changed, 1 differences to look at, 2 the site is broken (or the tool itself failed).
import { parseArgs } from 'node:util'
import { loadConfig, selectPages } from '../src/config.mjs'
import { launch } from '../src/capture.mjs'
import { guard } from '../src/compare.mjs'
import { toMarkdown, writeReport } from '../src/report.mjs'
import { listPages, serve } from '../src/serve.mjs'
import { pickByLayout, readPage, sitemapPages } from '../src/layouts.mjs'

const { values: v } = parseArgs({ options: { before: { type: 'string' }, after: { type: 'string' }, config: { type: 'string' }, out: { type: 'string', default: 'report' }, name: { type: 'string', default: '' } } })
if (!v.before || !v.after) {
	console.error('Usage: update-guard --before <dir|url> --after <dir|url> [--config file.json] [--out dir] [--name text]')
	process.exit(2)
}
try {
	const isUrl = s => /^https?:/.test(s)
	const config = loadConfig(v.config)
	const open = async s => (isUrl(s) ? { origin: new URL(s).origin, close() {} } : serve(s))
	const [b, a] = [await open(v.before), await open(v.after)]
	// The new version decides what there is to check: its pages, and for "layouts" the building blocks they are made of.
	const mode = config.pages
	const found = Array.isArray(config.pages) ? null : isUrl(v.after) ? await sitemapPages(a.origin, config.headers) : listPages(v.after)
	config.pages = selectPages(config, found)
	if (mode === 'layouts') {
		const html = new Map()
		for (const p of config.pages) html.set(p, isUrl(v.after) ? await (await fetch(a.origin + p, { headers: config.headers })).text() : readPage(v.after, p))
		const picked = pickByLayout(html)
		config.picked = { from: config.pages.length, pages: picked, skipped: config.pages.filter(p => !picked.some(k => k.path === p)) }
		config.pages = picked.map(p => p.path)
	}
	const browser = await launch()
	const result = await guard(browser, b.origin, a.origin, config)
	result.picked = config.picked
	await browser.close()
	b.close()
	a.close()
	writeReport(v.out, result, result.before, result.after, v.name, { before: v.before, after: v.after })
	console.log(toMarkdown(result, v.name))
	console.error(`Checked: ${config.pages.join(', ')} at ${config.widths.join(', ')} px; views measured again: ${result.remeasured}`)
	process.exitCode = { ok: 0, warning: 1, error: 2 }[result.status]
} catch (e) {
	console.error(`update-guard failed: ${e.message}`)
	process.exitCode = 2
}
