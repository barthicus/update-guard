// Picks pages by layout: the fewest pages that together contain every building block of the site, so ten case studies
// built from the same template cost one page, while a case study with a block no other page has is still checked.
// A building block is an element's tag and classes together with its parent's, read from the HTML.
import fs from 'node:fs'
import path from 'node:path'

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])

export function blocksOf(html) {
	const out = new Set(), stack = []
	html = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, '')
		// The inside of an inline SVG is a drawing, not layout.
		.replace(/(<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>)[\s\S]*?<\/svg>/gi, '$1</svg>')
	for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g)) {
		const tag = m[2].toLowerCase()
		if (m[1]) {
			const i = stack.findLastIndex(x => x.tag === tag)
			if (i >= 0) stack.length = i
			continue
		}
		const cls = (m[3].match(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/) ?? []).slice(1).join('').split(/\s+/).filter(Boolean).sort()
		const me = [tag, ...cls].join('.')
		out.add(`${stack.at(-1)?.me ?? ''} > ${me}`)
		if (!VOID.has(tag) && !m[4]) stack.push({ tag, me })
	}
	return out
}

/** Greedy set cover; returns the chosen paths in order, each with the number of blocks it added. */
export function pickByLayout(htmlByPath) {
	const blocks = new Map([...htmlByPath].map(([p, html]) => [p, blocksOf(html)]))
	const left = new Set([...blocks.values()].flatMap(s => [...s]))
	const chosen = []
	while (left.size) {
		let best = null
		for (const [p, s] of blocks) {
			let gain = 0
			for (const b of s) if (left.has(b)) gain++
			if (!best || gain > best.gain || (gain === best.gain && p.length < best.path.length)) best = { path: p, gain }
		}
		for (const b of blocks.get(best.path)) left.delete(b)
		blocks.delete(best.path)
		chosen.push(best)
	}
	return chosen
}

/** The HTML of a page of a build folder, found the way the static server finds it. */
export function readPage(dir, page) {
	const f = path.join(dir, page.endsWith('/') ? `${page}index.html` : page.endsWith('.html') ? page : `${page}.html`)
	return fs.readFileSync(fs.existsSync(f) ? f : path.join(dir, page, 'index.html'), 'utf8')
}

/** Pages listed in a live site's sitemap (sitemap-index.xml or sitemap.xml, nested sitemaps followed). */
export async function sitemapPages(origin, headers) {
	const get = async url => {
		const r = await fetch(url, { headers, redirect: 'follow' })
		return r.ok ? r.text() : null
	}
	const out = new Set()
	const read = async (url, depth) => {
		const xml = await get(url)
		if (!xml) return false
		const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(m => m[1].replaceAll('&amp;', '&'))
		for (const loc of locs) {
			const u = new URL(loc)
			if (/<sitemapindex/.test(xml) && depth < 3) await read(new URL(u.pathname + u.search, origin).href, depth + 1)
			else out.add(u.pathname)
		}
		return true
	}
	for (const name of ['/sitemap-index.xml', '/sitemap.xml']) if (await read(origin + name, 0)) break
	return [...out].sort()
}
