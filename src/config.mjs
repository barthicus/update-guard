// A project's settings: what to check and what to leave alone. Mistakes in the file are errors, never silently ignored.
import fs from 'node:fs'

export const CHECKS = {
	page: 'the page opens (no 4xx/5xx)',
	fatal: 'the page finishes loading',
	js: 'no new JavaScript errors',
	console: 'no new console errors',
	resource: 'no files that fail to load',
	massive: 'most of the page restyled, or CSS missing',
	font: 'font family, size, weight, line height',
	style: 'colours, backgrounds, corners, shadows',
	layout: 'margins, paddings, display, grid, position',
	move: 'elements that moved with no style change',
	size: 'elements that changed size with no style change',
	gone: 'elements that disappeared',
	new: 'elements that appeared',
	text: 'text and page title',
	link: 'link targets',
	image: 'broken, swapped or different pictures',
	pixels: 'anything else that looks different',
	overflow: 'the page is wider than the screen',
	cls: 'layout shift while loading',
}
const DEFAULTS = { pages: 'all', exclude: [], widths: [360, 768, 1440], mask: [], checks: {}, ignore: [], clsRise: 0.02, tolerance: 2, concurrency: 4, blockExternal: true, locale: 'en-US' }
const KEYS = [...Object.keys(DEFAULTS), 'headers', 'storageState', 'timeout', 'height']
const LEVELS = ['error', 'warning', 'off']

export function loadConfig(file) {
	if (!file) return checkConfig({})
	if (!fs.existsSync(file)) throw new Error(`No config file at ${file}`)
	try {
		return checkConfig(JSON.parse(fs.readFileSync(file, 'utf8')))
	} catch (e) {
		throw new Error(`${file}: ${e.message}`)
	}
}

export function checkConfig(raw) {
	const fail = m => { throw new Error(m) }
	for (const k of Object.keys(raw)) if (!KEYS.includes(k)) fail(`unknown setting "${k}" (known: ${KEYS.join(', ')})`)
	const c = { ...DEFAULTS, ...raw }
	if (!['all', 'layouts'].includes(c.pages) && !(Array.isArray(c.pages) && c.pages.length && c.pages.every(p => typeof p === 'string' && p.startsWith('/')))) fail('"pages" is "all", "layouts" or a list of paths starting with /')
	if (!Array.isArray(c.widths) || !c.widths.length || !c.widths.every(w => Number.isInteger(w) && w >= 200 && w <= 4000)) fail('"widths" is a list of screen widths in pixels')
	for (const k of ['exclude', 'mask', 'ignore']) if (!Array.isArray(c[k])) fail(`"${k}" is a list`)
	for (const [k, v] of Object.entries(c.checks)) {
		if (!CHECKS[k]) fail(`unknown check "${k}" (known: ${Object.keys(CHECKS).join(', ')})`)
		if (!LEVELS.includes(v)) fail(`check "${k}" must be one of: ${LEVELS.join(', ')}`)
	}
	for (const r of c.ignore) {
		for (const k of Object.keys(r)) if (!['page', 'check', 'element', 'why'].includes(k)) fail(`unknown setting "${k}" in "ignore" (known: page, check, element, why)`)
		if (!r.check && !r.element) fail('an "ignore" rule needs "check" or "element"; to skip a whole page use "exclude"')
		if (r.check && !CHECKS[r.check]) fail(`unknown check "${r.check}" in "ignore"`)
	}
	return c
}

/** `/work/*` style patterns: * is anything. */
export const matches = (pattern, path) => new RegExp(`^${pattern.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(path)

/** The pages to check: the listed ones or all found, without the excluded ones. Never an empty list. */
export function selectPages(config, found) {
	const listed = Array.isArray(config.pages)
	if (!listed && !found) throw new Error(`"pages": "${config.pages}" needs a build folder or a sitemap; without them list the pages`)
	const pages = (listed ? config.pages : found).filter(p => !config.exclude.some(x => matches(x, p)))
	if (!pages.length) throw new Error('There are no pages to check')
	return pages
}

/** Applies a project's severities and exceptions to the findings of one page. */
export function applyRules(findings, path, config) {
	return findings.flatMap(f => {
		if (config.ignore?.some(r => (!r.page || matches(r.page, path)) && (!r.check || r.check === f.type) && (!r.element || f.el.includes(r.element)))) return []
		const level = config.checks?.[f.type]
		return level === 'off' ? [] : [level ? { ...f, severity: level } : f]
	})
}
