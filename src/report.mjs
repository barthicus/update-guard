import fs from 'node:fs'
import path from 'node:path'
import { PNG } from 'pngjs'
import { crop, decode } from './pixels.mjs'

const STATUS = { ok: ['✅', 'Safe to update'], warning: ['🟡', 'Changes found, review before merging'], error: ['🔴', 'Site broken, do not update'] }
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const where = g => `${g.paths.length > 3 ? `${g.paths.length} pages` : g.paths.join(', ')} · ${g.widths.join(', ')} px${g.regions.length && g.regions.length < 4 ? ' · ' + g.regions.join(', ') : ''}`
const who = g => (g.elements.length > 1 ? `${g.elements[0]} and ${g.elements.length - 1} similar` : g.elements[0])
const title = g => `${who(g)}: ${g.text}${g.texts.length > 1 ? ' (values differ by width or element)' : ''}`

const SCOPE = 'Every page is opened in Chrome, in the old and the new version, at every width. The test compares the position, size and look of every element (colors, fonts, spacing, text, links, images), a full-page screenshot pixel by pixel, layout shift while the page loads on a slow connection (CLS), JavaScript and console errors, and files that fail to load. A difference is reported only if it shows up again in later runs. Animations, video, forms and other browsers need tests of their own.'

// One row per page, one column per width: the worst finding in that view.
function grid(result) {
	const paths = [...new Set(result.pages.map(p => p.path))].sort(), widths = [...new Set(result.pages.map(p => p.width))].sort((a, b) => a - b)
	const cell = new Map(result.pages.map(p => [`${p.width} ${p.path}`, p.findings.some(f => f.severity === 'error') ? 'error' : p.findings.length ? 'warning' : 'ok']))
	return { paths, widths, cell: (path, width) => STATUS[cell.get(`${width} ${path}`) ?? 'ok'][0] }
}

export function toMarkdown(result, name = '') {
	const [icon, text] = STATUS[result.status]
	const { paths, widths, cell } = grid(result)
	const lines = [`## ${icon} ${text}${name ? `: ${name}` : ''}`, '']
	lines.push(`| Page | ${widths.map(w => `${w} px`).join(' | ')} |`, `| --- |${widths.map(() => ' :-: |').join('')}`)
	for (const p of paths) lines.push(`| \`${p}\` | ${widths.map(w => cell(p, w)).join(' | ')} |`)
	lines.push('')
	if (result.groups.length) lines.push(...result.groups.map(g => `- ${STATUS[g.severity][0]} **${title(g).replace(/</g, '&lt;')}**  \n  ${where(g)}`), '')
	const rest = result.picked?.skipped ?? []
	if (rest.length) lines.push(`<details><summary>${rest.length} more ${rest.length === 1 ? 'page uses' : 'pages use'} the same building blocks as the ones checked</summary>`, '', rest.map(p => `\`${p}\``).join(', '), '', '</details>', '')
	lines.push('<details><summary>What this test checks</summary>', '', SCOPE, '', '</details>')
	return lines.join('\n') + '\n'
}

function outlined(png, r) {
	if (!r || !png) return null
	const area = { x: r.x, y: r.y, w: Math.min(r.w, 900), h: Math.min(Math.max(r.h, 1), 600) }
	const c = crop(png, area, 40)
	if (!c) return null
	const { width, height, data } = c.png
	const x0 = Math.round(area.x - c.x), y0 = Math.round(area.y - c.y), x1 = Math.round(x0 + area.w), y1 = Math.round(y0 + area.h)
	const dot = (x, y) => { if (x >= 0 && y >= 0 && x < width && y < height) data.set([255, 60, 90, 255], (y * width + x) * 4) }
	for (let t = 1; t <= 2; t++) {
		for (let x = x0 - t; x <= x1 + t; x++) dot(x, y0 - t), dot(x, y1 + t)
		for (let y = y0 - t; y <= y1 + t; y++) dot(x0 - t, y), dot(x1 + t, y)
	}
	return 'data:image/png;base64,' + PNG.sync.write(c.png).toString('base64')
}

export function writeReport(dir, result, before, after, name = '') {
	fs.mkdirSync(dir, { recursive: true })
	const [icon, text] = STATUS[result.status]
	const cache = new Map()
	const shot = (map, key, tag) => {
		const id = tag + key
		if (!cache.has(id)) cache.set(id, map.get(key)?.png ? decode(map.get(key).png) : null)
		return cache.get(id)
	}
	const { paths, widths, cell } = grid(result)
	const table = `<table><tr><th>Page</th>${widths.map(w => `<th>${w} px</th>`).join('')}</tr>${paths.map(p => `<tr><td><code>${esc(p)}</code></td>${widths.map(w => `<td>${cell(p, w)}</td>`).join('')}</tr>`).join('')}</table>`
	const cards = result.groups.slice(0, 60).map(g => {
		const f = g.sample, key = `${f.width} ${f.path}`
		const imgs = f.kind === 'page' ? [] : [['before', outlined(shot(before, key, 'b'), f.before)], ['after', outlined(shot(after, key, 'a'), f.after)]]
		return `<article class="${g.severity}"><h2>${STATUS[g.severity][0]} ${esc(who(g))}</h2><p>${g.texts.slice(0, 4).map(esc).join('<br>')}</p><small>${esc(where(g))}</small><div class="shots">${imgs.map(([t, src]) => `<figure><figcaption>${t}</figcaption>${src ? `<img src="${src}" alt="">` : '<em>not available</em>'}</figure>`).join('')}</div></article>`
	})
	fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${icon} ${esc(name || text)}</title><style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui;max-width:1100px;margin:2rem auto;padding:0 16px}article{border:1px solid #8886;border-left:6px solid #e0a800;border-radius:8px;padding:1rem 1.25rem;margin:1rem 0}article.error{border-left-color:#d33}h2{font-size:1.05rem;margin:0}p{margin:.35rem 0}small{opacity:.75}.shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;margin-top:.75rem}figure{margin:0}figcaption{font-size:.8rem;opacity:.7}img{max-width:100%;border:1px solid #8884;border-radius:4px}table{border-collapse:collapse;margin:1rem 0}th,td{border:1px solid #8886;padding:.3rem .8rem;text-align:center}td:first-child{text-align:left}details{margin:1rem 0;font-size:.9rem;opacity:.8}</style><h1>${icon} ${esc(text)}</h1><p>${esc(name)} · ${result.pages.length} views checked, ${result.groups.length} causes found, ${result.pages.reduce((s, p) => s + p.consequences, 0)} knock-on changes left out (elements that were only pushed aside)</p>${table}${cards.join('')}<details><summary>What this test checks</summary><p>${esc(SCOPE)}</p></details>`)
	fs.writeFileSync(path.join(dir, 'report.md'), toMarkdown(result, name))
	fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify({ status: result.status, name, groups: result.groups.map(({ sample, ...g }) => g) }, null, '\t'))
}
