import fs from 'node:fs'
import path from 'node:path'
import { PNG } from 'pngjs'
import { crop, decode } from './pixels.mjs'

const STATUS = { ok: ['✅', 'Aktualizacja może wejść'], warning: ['🟡', 'Są różnice, sprawdź przed scaleniem'], error: ['🔴', 'Błąd: nie aktualizować'] }
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const where = g => `${g.paths.length > 3 ? `${g.paths.length} podstron` : g.paths.join(', ')} · ${g.widths.join(', ')} px${g.regions.length && g.regions.length < 4 ? ' · ' + g.regions.join(', ') : ''}`
const who = g => (g.elements.length > 1 ? `${g.elements[0]} i ${g.elements.length - 1} podobnych` : g.elements[0])
const title = g => `${who(g)}: ${g.text}${g.texts.length > 1 ? ' (wartości różnią się zależnie od szerokości lub elementu)' : ''}`

const SCOPE = 'Każda strona jest otwierana w Chrome w starej i w nowej wersji, przy każdej szerokości. Porównywane są: położenie, rozmiar i wygląd każdego elementu (kolory, czcionki, odstępy, teksty, linki, obrazki), zdjęcie całej strony piksel po pikselu, przesunięcia układu podczas ładowania na wolnym łączu (CLS), błędy JavaScriptu i w konsoli oraz pliki, które się nie załadowały. Różnica jest zgłaszana tylko wtedy, gdy powtarza się w kolejnych próbach. Animacje, wideo, formularze i inne przeglądarki wymagają osobnych testów.'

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
	lines.push(`| Strona | ${widths.map(w => `${w} px`).join(' | ')} |`, `| --- |${widths.map(() => ' :-: |').join('')}`)
	for (const p of paths) lines.push(`| \`${p}\` | ${widths.map(w => cell(p, w)).join(' | ')} |`)
	lines.push('')
	if (result.groups.length) lines.push(...result.groups.map(g => `- ${STATUS[g.severity][0]} **${title(g).replace(/</g, '&lt;')}**  \n  ${where(g)}`), '')
	const rest = result.picked?.skipped ?? []
	if (rest.length) lines.push(`<details><summary>Pozostałe strony (${rest.length}) są zbudowane z tych samych elementów co sprawdzone</summary>`, '', rest.map(p => `\`${p}\``).join(', '), '', '</details>', '')
	lines.push('<details><summary>Co sprawdza ten test</summary>', '', SCOPE, '', '</details>')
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
	const table = `<table><tr><th>Strona</th>${widths.map(w => `<th>${w} px</th>`).join('')}</tr>${paths.map(p => `<tr><td><code>${esc(p)}</code></td>${widths.map(w => `<td>${cell(p, w)}</td>`).join('')}</tr>`).join('')}</table>`
	const cards = result.groups.slice(0, 60).map(g => {
		const f = g.sample, key = `${f.width} ${f.path}`
		const imgs = f.kind === 'page' ? [] : [['przed', outlined(shot(before, key, 'b'), f.before)], ['po', outlined(shot(after, key, 'a'), f.after)]]
		return `<article class="${g.severity}"><h2>${STATUS[g.severity][0]} ${esc(who(g))}</h2><p>${g.texts.slice(0, 4).map(esc).join('<br>')}</p><small>${esc(where(g))}</small><div class="shots">${imgs.map(([t, src]) => `<figure><figcaption>${t}</figcaption>${src ? `<img src="${src}" alt="">` : '<em>brak</em>'}</figure>`).join('')}</div></article>`
	})
	fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><html lang="pl"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${icon} ${esc(name || text)}</title><style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui;max-width:1100px;margin:2rem auto;padding:0 16px}article{border:1px solid #8886;border-left:6px solid #e0a800;border-radius:8px;padding:1rem 1.25rem;margin:1rem 0}article.error{border-left-color:#d33}h2{font-size:1.05rem;margin:0}p{margin:.35rem 0}small{opacity:.75}.shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;margin-top:.75rem}figure{margin:0}figcaption{font-size:.8rem;opacity:.7}img{max-width:100%;border:1px solid #8884;border-radius:4px}table{border-collapse:collapse;margin:1rem 0}th,td{border:1px solid #8886;padding:.3rem .8rem;text-align:center}td:first-child{text-align:left}details{margin:1rem 0;font-size:.9rem;opacity:.8}</style><h1>${icon} ${esc(text)}</h1><p>${esc(name)} · sprawdzono ${result.pages.length} widoków, przyczyn: ${result.groups.length}, pominiętych skutków (elementy tylko przepchnięte): ${result.pages.reduce((s, p) => s + p.consequences, 0)}</p>${table}${cards.join('')}<details><summary>Co sprawdza ten test</summary><p>${esc(SCOPE)}</p></details>`)
	fs.writeFileSync(path.join(dir, 'report.md'), toMarkdown(result, name))
	fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify({ status: result.status, name, groups: result.groups.map(({ sample, ...g }) => g) }, null, '\t'))
}
