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

// The element outlined in red on a crop of the screenshot, as a PNG file.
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
	return PNG.sync.write(c.png)
}

// The report as HTML with inline styles only, so that it looks the same in a browser and in a mail client.
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif", MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace'
const INK = '#1f2328', MUTED = '#59636e', LINE = '#d0d7de', FAINT = '#eaeef2'
const ACCENT = { ok: '#1a7f37', warning: '#bf8700', error: '#cf222e' }
// Mail clients turn anything that looks like a domain into a link; a zero-width space after the dot stops them.
const plain = s => esc(s).replace(/\.(?=[a-z])/gi, '.&#8203;')

function html(result, name, pictures, { limit, note = '' }) {
	const [icon, text] = STATUS[result.status]
	const { paths, widths, cell } = grid(result)
	const head = `<div style="border-left:4px solid ${ACCENT[result.status]};padding:2px 0 2px 14px;margin:0 0 20px"><div style="font-size:21px;font-weight:600;line-height:1.3">${icon} ${esc(text)}</div>${name ? `<div style="font-size:15px;color:${MUTED};margin-top:3px">${esc(name)}</div>` : ''}</div>`
	const cards = result.groups.slice(0, limit).map((g, i) => {
		const shots = pictures(g, i)
		const figure = ([label, src]) => `<td width="50%" valign="top" style="padding:0 ${label === 'Before' ? '6px 0 0' : '0 0 6px'}"><div style="font-size:12px;color:${MUTED};margin:0 0 4px">${label}</div>${src ? `<img src="${src}" alt="${label}" width="320" style="display:block;width:100%;max-width:320px;height:auto;border:1px solid ${LINE};border-radius:4px">` : `<div style="font-size:13px;color:${MUTED}">not available</div>`}</td>`
		return `<div style="border:1px solid ${LINE};border-left:4px solid ${ACCENT[g.severity]};border-radius:6px;padding:12px 16px;margin:0 0 14px"><div style="font-weight:600">${STATUS[g.severity][0]} ${plain(who(g))}</div><div style="margin:2px 0 4px">${g.texts.slice(0, 4).map(plain).join('<br>')}</div><div style="font-size:13px;color:${MUTED}">${plain(where(g))}</div>${shots.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px"><tr>${shots.map(figure).join('')}</tr></table>` : ''}</div>`
	})
	const more = result.groups.length > limit ? `<p style="color:${MUTED};margin:0 0 14px">And ${result.groups.length - limit} more in the full report.</p>` : ''
	const th = `white-space:nowrap;padding:6px 14px;border-bottom:1px solid ${LINE};font-size:13px;color:${MUTED};font-weight:600`
	const table = `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:${cards.length ? '22px' : '0'} 0 0;font-size:14px"><tr><th align="left" style="${th};padding-left:0">Page</th>${widths.map(w => `<th align="center" style="${th}">${w} px</th>`).join('')}</tr>${paths.map(p => `<tr><td style="padding:6px 14px 6px 0;border-bottom:1px solid ${FAINT};font-family:${MONO};font-size:13px">${esc(p)}</td>${widths.map(w => `<td align="center" style="padding:6px 14px;border-bottom:1px solid ${FAINT}">${cell(p, w)}</td>`).join('')}</tr>`).join('')}</table>`
	const rest = result.picked?.skipped ?? []
	const foot = `<div style="margin:26px 0 0;padding:12px 0 0;border-top:1px solid ${FAINT};font-size:12px;line-height:1.5;color:${MUTED}">${rest.length ? `<p style="margin:0 0 8px">${rest.length} more ${rest.length === 1 ? 'page is' : 'pages are'} built from the same blocks as the ones checked: ${rest.map(esc).join(', ')}.</p>` : ''}<p style="margin:0">${esc(SCOPE)}</p></div>`
	return `<div style="font-family:${FONT};font-size:15px;line-height:1.5;color:${INK};max-width:720px">${head}${note}${cards.join('')}${more}${table}${foot}</div>`
}

export function writeReport(dir, result, before, after, name = '') {
	fs.mkdirSync(path.join(dir, 'mail'), { recursive: true })
	const [icon, text] = STATUS[result.status]
	const cache = new Map()
	const shot = (map, key, tag) => {
		const id = tag + key
		if (!cache.has(id)) cache.set(id, map.get(key)?.png ? decode(map.get(key).png) : null)
		return cache.get(id)
	}
	const crops = new Map()
	const pictures = g => {
		const f = g.sample, key = `${f.width} ${f.path}`
		if (f.kind === 'page') return []
		if (!crops.has(g)) crops.set(g, [['Before', outlined(shot(before, key, 'b'), f.before)], ['After', outlined(shot(after, key, 'a'), f.after)]])
		return crops.get(g)
	}
	const inline = g => pictures(g).map(([label, png]) => [label, png && 'data:image/png;base64,' + png.toString('base64')])
	// The mail refers to its pictures by content id ("cid:2-after"); they sit next to it in mail/.
	const attached = (g, i) => pictures(g).map(([label, png]) => {
		if (!png) return [label, null]
		const id = `${i + 1}-${label.toLowerCase()}`
		fs.writeFileSync(path.join(dir, 'mail', id + '.png'), png)
		return [label, 'cid:' + id]
	})
	const stats = `<p style="font:13px/1.5 ${FONT};color:${MUTED};margin:0 0 18px">${result.pages.length} views checked · ${result.groups.length} ${result.groups.length === 1 ? 'cause' : 'causes'} found · ${result.pages.reduce((s, p) => s + p.consequences, 0)} knock-on changes left out (elements that were only pushed aside)</p>`
	fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${icon} ${esc(name || text)}</title></head><body style="margin:0;background:#f6f8fa"><div style="max-width:760px;margin:24px auto;padding:24px 20px;background:#fff;border:1px solid ${LINE};border-radius:12px">${html(result, name, inline, { limit: 60, note: stats })}</div></body></html>`)
	fs.writeFileSync(path.join(dir, 'mail.html'), html(result, name, attached, { limit: 8, note: '<!--note-->' }))
	fs.writeFileSync(path.join(dir, 'report.md'), toMarkdown(result, name))
	fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify({ status: result.status, name, groups: result.groups.map(({ sample, ...g }) => g) }, null, '\t'))
}
