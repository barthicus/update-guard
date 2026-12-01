import { captureSite, launch } from './capture.mjs'
import { applyRules } from './config.mjs'
import { matchTrees } from './match.mjs'
import { diffDom, diffPage } from './diff.mjs'
import { diffPixels } from './pixels.mjs'

const DEFAULTS = { tolerance: 2, clsRise: 0.02 }
const keyOf = f => `${f.type}|${f.kind}|${f.region}|${f.el}${f.kind === 'page' && !['cls', 'massive'].includes(f.type) ? f.text : ''}`

function compareOne(b, a, options) {
	const findings = diffPage(b, a, options)
	let share = null, consequences = 0
	if (b.dom && a.dom && a.status < 400) {
		const root = matchTrees(b.dom.body, a.dom.body)
		const dom = diffDom(b.dom, a.dom, root, options.tolerance)
		const pix = dom.massive || dom.pageFont ? { findings: [], share: null } : diffPixels(b.png, a.png, dom.pairs, dom.findings)
		// A computed value that differs without drawing anything different (say, a colour written another way) is noise.
		const real = pix.share === 0 ? dom.findings.filter(f => ['text', 'link', 'image'].includes(f.type) || f.geometry) : dom.findings
		findings.push(...real, ...pix.findings)
		share = pix.share
		consequences = dom.consequences
	}
	return { findings: applyRules(findings, b.path, options), share, consequences }
}

/**
 * Compares two versions of a site, each given as its origin. A view with findings is captured again, both versions of it:
 * - what differs between the two captures of the OLD version is the page's own noise (a clock, a carousel) and is dropped,
 * - what did not happen again, every time, is dropped too, except errors, which stay as warnings.
 */
export async function guard(browser, beforeOrigin, afterOrigin, config) {
	const options = { ...DEFAULTS, ...config }
	const before = await captureSite(browser, beforeOrigin, config)
	const broken = [...before.values()].filter(p => !p.dom || p.status >= 400)
	if (broken.length) throw new Error(`The old version does not load: ${[...new Set(broken.map(p => `${p.path} (${p.errors.at(-1)?.text ?? p.status})`))].join(', ')}`)
	const after = await captureSite(browser, afterOrigin, config)
	const pages = [...before].map(([key, b]) => ({ key, path: b.path, width: b.width, ...compareOne(b, after.get(key), options) }))
	let suspects = pages.filter(p => p.findings.length)
	const first = new Map(pages.map(p => [p.key, { b: before.get(p.key), a: after.get(p.key) }]))
	// Two more rounds, each in a browser of its own and under less load than the one before.
	const unsure = suspects.length
	for (const load of [2, 1]) {
		suspects = suspects.filter(p => p.findings.length)
		if (!suspects.length) break
		const fresh = await launch()
		const views = suspects.map(p => [p.width, p.path])
		const b2 = await captureSite(fresh, beforeOrigin, config, views, load)
		const a2 = await captureSite(fresh, afterOrigin, config, views, load)
		await fresh.close()
		for (const p of suspects) {
			const { b, a } = first.get(p.key), old = b2.get(p.key).dom ? b2.get(p.key) : b
			const keys = (x, y) => new Set(compareOne(x, y, options).findings.map(keyOf))
			const noise = keys(b, old), again = keys(old, a2.get(p.key)), crossed = keys(old, a)
			p.findings = p.findings.filter(f => !noise.has(keyOf(f))).flatMap(f => {
				if (again.has(keyOf(f)) && crossed.has(keyOf(f))) return [f]
				if (f.severity !== 'error' && !f.flaky) return []
				return [f.flaky ? f : { ...f, severity: 'warning', flaky: true, text: `${f.text} (nie w każdej próbie)` }]
			})
		}
	}
	for (const p of pages) p.findings = p.findings.map(f => ({ ...f, path: p.path, width: p.width }))
	return { ...summarise(pages), remeasured: unsure, before, after }
}

function summarise(pages) {
	const groups = new Map()
	for (const f of pages.flatMap(p => p.findings)) {
		const what = ['cls', 'massive'].includes(f.type) ? '' : f.text.replace(/[\d.,]+/g, '#')
		const key = [f.severity, f.type, f.kind, f.kind === 'page' && !['cls', 'massive'].includes(f.type) ? f.text : what].join('|')
		const g = groups.get(key) ?? { severity: f.severity, type: f.type, text: f.text, elements: new Set(), regions: new Set(), paths: new Set(), widths: new Set(), texts: new Set(), count: 0, sample: f }
		g.elements.add(f.el)
		g.regions.add(f.region)
		g.paths.add(f.path)
		g.widths.add(f.width)
		g.texts.add(f.text)
		g.count++
		groups.set(key, g)
	}
	// The same change on several kinds of elements (all corners square, all gaps smaller) is one change.
	const bySig = Map.groupBy([...groups.values()].filter(g => g.sample.sig), g => `${g.severity}|${g.sample.sig}`)
	for (const same of bySig.values()) {
		if (same.length < 3) continue
		const [head, ...rest] = same.sort((x, y) => y.count - x.count)
		for (const g of rest) {
			for (const k of ['elements', 'regions', 'paths', 'widths']) g[k].forEach(v => head[k].add(v))
			head.count += g.count
			for (const [k, v] of groups) if (v === g) groups.delete(k)
		}
		head.text = head.sample.change
		head.texts = new Set([head.text])
	}
	const list = [...groups.values()].map(g => ({ ...g, elements: [...g.elements], regions: [...g.regions].filter(Boolean), paths: [...g.paths], widths: [...g.widths].sort((a, b) => a - b), texts: [...g.texts] }))
	const rank = { error: 0, warning: 1 }
	list.sort((a, b) => rank[a.severity] - rank[b.severity] || b.count - a.count)
	return { status: list.some(g => g.severity === 'error') ? 'error' : list.length ? 'warning' : 'ok', groups: list, pages }
}
