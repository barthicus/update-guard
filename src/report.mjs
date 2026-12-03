import fs from 'node:fs'
import path from 'node:path'
import { PNG } from 'pngjs'
import { crop, decode } from './pixels.mjs'

const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
const HOME = 'https://github.com/barthicus/update-guard'
const STATUS = { ok: ['✅', 'No changes found'], warning: ['🟡', 'Changes found, review before merging'], error: ['🔴', 'Site broken, do not update'] }
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const where = g => `${g.paths.length > 3 ? `${g.paths.length} pages` : g.paths.join(', ')} · ${g.widths.join(', ')} px${g.regions.length && g.regions.length < 4 ? ' · ' + g.regions.join(', ') : ''}`
const who = g => (g.elements.length > 1 ? `${g.elements[0]} and ${g.elements.length - 1} similar` : g.elements[0])
const title = g => `${who(g)}: ${g.text}${g.texts.length > 1 ? ' (values differ by width or element)' : ''}`
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`

const SCOPE = 'Every page is opened in Chrome, in the old and the new version, at every width. The test compares the position, size and look of every element (colors, fonts, spacing, text, links, images), a full-page screenshot pixel by pixel, layout shift while the page loads on a slow connection (CLS), JavaScript and console errors, and files that fail to load. A difference is reported only if it shows up again in later runs. Animations, video, forms and other browsers need tests of their own.'

// One row per page, one column per width: how many differences each view has, and the worst of them.
function grid(result) {
	const paths = [...new Set(result.pages.map(p => p.path))].sort(), widths = [...new Set(result.pages.map(p => p.width))].sort((a, b) => a - b)
	const views = new Map(result.pages.map(p => [`${p.width} ${p.path}`, p.findings]))
	const view = (path, width) => {
		const found = views.get(`${width} ${path}`) ?? []
		const severity = found.some(f => f.severity === 'error') ? 'error' : found.length ? 'warning' : 'ok'
		// Grouped causes, not raw findings: the same cause seen twice in one view counts once.
		const count = result.groups.filter(g => g.paths.includes(path) && g.widths.includes(width)).length || found.length
		return { severity, count, label: severity === 'ok' ? '✅' : `${STATUS[severity][0]} ${count}` }
	}
	const affected = paths.filter(p => widths.some(w => view(p, w).severity !== 'ok')).length
	return { paths, widths, view, affected }
}

const summary = (result, g) => result.groups.length
	? `${plural(result.groups.length, 'difference')} on ${g.affected} of ${plural(g.paths.length, 'page')} checked.`
	: `No differences on the ${plural(g.paths.length, 'page')} checked, at ${g.widths.join(', ')} px.`

export function toMarkdown(result, name = '') {
	const [icon, text] = STATUS[result.status]
	const g = grid(result)
	const lines = [`## ${icon} ${text}${name ? `: ${name}` : ''}`, '', summary(result, g), '']
	lines.push(`| Page | ${g.widths.map(w => `${w} px`).join(' | ')} |`, `| --- |${g.widths.map(() => ' :-: |').join('')}`)
	for (const p of g.paths) lines.push(`| \`${p}\` | ${g.widths.map(w => g.view(p, w).label).join(' | ')} |`)
	lines.push('')
	if (result.groups.length) lines.push(...result.groups.map(x => `- ${STATUS[x.severity][0]} **${title(x).replace(/</g, '&lt;')}**  \n  ${where(x)}`), '')
	const rest = result.picked?.skipped ?? []
	if (rest.length) lines.push(`<details><summary>${rest.length} more ${rest.length === 1 ? 'page uses' : 'pages use'} the same building blocks as the ones checked</summary>`, '', rest.map(p => `\`${p}\``).join(', '), '', '</details>', '')
	lines.push('<details><summary>What this test checks</summary>', '', SCOPE, '', '</details>', '', `<sub>Checked by [update-guard](${HOME}) ${VERSION}</sub>`)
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

// The mail: a short overview with inline styles only (mail clients drop most CSS). The details are in the report page.
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif", MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace'
const INK = '#1f2328', MUTED = '#59636e', LINE = '#d0d7de', FAINT = '#eaeef2'
const ACCENT = { ok: '#1a7f37', warning: '#9a6700', error: '#cf222e' }
const TINT = { ok: '', warning: 'background:#fff8c5;', error: 'background:#ffebe9;' }

function mail(result, name) {
	const [icon, text] = STATUS[result.status]
	const g = grid(result)
	const head = `<div style="border-left:4px solid ${ACCENT[result.status]};padding:2px 0 2px 14px;margin:0 0 20px"><div style="font-size:21px;font-weight:600;line-height:1.3">${icon} ${esc(text)}</div>${name ? `<div style="font-size:15px;color:${MUTED};margin-top:3px">${esc(name)}</div>` : ''}</div>`
	const th = `white-space:nowrap;padding:6px 14px;border-bottom:1px solid ${LINE};font-size:13px;color:${MUTED};font-weight:600`
	const td = `padding:6px 14px;border-bottom:1px solid ${FAINT}`
	const table = `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px"><tr><th align="left" style="${th};padding-left:0">Page</th>${g.widths.map(w => `<th align="center" style="${th}">${w} px</th>`).join('')}</tr>${g.paths.map(p => `<tr><td style="${td};padding-left:0;font-family:${MONO};font-size:13px">${esc(p)}</td>${g.widths.map(w => { const v = g.view(p, w); return `<td align="center" style="${td};white-space:nowrap;${TINT[v.severity]}${v.severity === 'ok' ? '' : 'font-weight:600'}">${v.label}</td>` }).join('')}</tr>`).join('')}</table>`
	const rest = result.picked?.skipped ?? []
	const foot = `<div style="margin:26px 0 0;padding:12px 0 0;border-top:1px solid ${FAINT};font-size:12px;line-height:1.5;color:${MUTED}">${rest.length ? `<p style="margin:0 0 8px">${rest.length} more ${rest.length === 1 ? 'page is' : 'pages are'} built from the same blocks as the ones checked, so they weren't opened separately.</p>` : ''}<p style="margin:0">Checked by <a href="${HOME}" style="color:${MUTED}">update-guard</a> ${VERSION}.</p></div>`
	return `<div style="font-family:${FONT};font-size:15px;line-height:1.5;color:${INK};max-width:680px">${head}<!--note--><p style="margin:0 0 12px">${esc(summary(result, g))}</p>${table}${foot}</div>`
}

// The report page: everything, with pictures. One self-contained file that opens in any browser, light or dark.
const CSS = `:root{color-scheme:light dark;--bg:#f6f8fa;--card:#fff;--ink:#1f2328;--muted:#59636e;--line:#d0d7de;--faint:#eaeef2;--ok:#1a7f37;--warning:#9a6700;--warning-bg:#fff8c5;--error:#cf222e;--error-bg:#ffebe9;--link:#0969da}
@media (prefers-color-scheme:dark){:root{--bg:#0d1117;--card:#151b23;--ink:#e6edf3;--muted:#9198a1;--line:#3d444d;--faint:#262c36;--ok:#3fb950;--warning:#d29922;--warning-bg:#bb800926;--error:#f85149;--error-bg:#f8514926;--link:#4493f8}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}code{font:13px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.wrap{max-width:1100px;margin:0 auto;padding:0 20px}
.bar{background:var(--card);border-bottom:1px solid var(--line);font-size:13px;color:var(--muted)}.bar .wrap{display:flex;justify-content:space-between;gap:12px;padding-top:10px;padding-bottom:10px}.bar b{color:var(--ink)}
.hero{padding:28px 0 8px}.verdict{display:inline-block;font-size:13px;font-weight:600;padding:3px 10px;border-radius:999px;border:1px solid}
.verdict.ok{color:var(--ok)}.verdict.warning{color:var(--warning);background:var(--warning-bg)}.verdict.error{color:var(--error);background:var(--error-bg)}
h1{font-size:26px;line-height:1.25;margin:10px 0 6px}h2{font-size:18px;margin:36px 0 12px}
.meta{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:16px 0 0;font-size:14px}.meta dt{color:var(--muted)}.meta dd{margin:0;overflow-wrap:anywhere}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:24px 0 0}.tile{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:12px 16px}.tile b{display:block;font-size:24px;line-height:1.2}.tile span{font-size:13px;color:var(--muted)}
.box{background:var(--card);border:1px solid var(--line);border-radius:8px;overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:14px}th,td{padding:8px 14px;border-bottom:1px solid var(--faint);white-space:nowrap}tr:last-child td{border-bottom:0}th{text-align:center;font-size:13px;color:var(--muted);font-weight:600;border-bottom:1px solid var(--line)}th:first-child,td:first-child{text-align:left}td{text-align:center}td.open{text-align:right;font-size:13px}td.open a{color:var(--link)}
td.warning{background:var(--warning-bg);font-weight:600}td.error{background:var(--error-bg);font-weight:600}td:not(.open) a{color:inherit}
.diff{background:var(--card);border:1px solid var(--line);border-left:4px solid var(--warning);border-radius:8px;padding:16px 18px;margin:0 0 16px;scroll-margin-top:16px}.diff.error{border-left-color:var(--error)}.diff:target{outline:2px solid var(--link)}
.diff h3{font-size:16px;margin:0}.diff .what{margin:4px 0}.diff .where{font-size:13px;color:var(--muted)}
.shots{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:14px}@media (max-width:700px){.shots{grid-template-columns:1fr}}
figure{margin:0}figcaption{font-size:12px;color:var(--muted);margin:0 0 4px;text-transform:uppercase;letter-spacing:.04em}figure img{display:block;max-width:100%;height:auto;border:1px solid var(--line);border-radius:6px}figure em{font-size:13px;color:var(--muted)}
.none{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:18px;color:var(--muted)}
footer{margin:40px 0 0;padding:16px 0 40px;border-top:1px solid var(--line);font-size:13px;color:var(--muted)}footer p{margin:0 0 8px;max-width:760px}
details{margin:0 0 12px}summary{cursor:pointer;color:var(--ink);font-weight:600}details p{margin:8px 0 0}
.lead{color:var(--muted);font-size:14px;margin:-6px 0 12px}.chips{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}.chips li{background:var(--card);border:1px solid var(--line);border-radius:6px;padding:3px 10px}.chips a{color:var(--ink)}`

function page(result, name, pictures, { before, after }) {
	const [icon, text] = STATUS[result.status]
	const g = grid(result)
	const isUrl = s => /^https?:/.test(s)
	const site = s => (isUrl(s) ? `<a href="${esc(s)}">${esc(s)}</a>` : `<code>${esc(s)}</code>`)
	// Each cell with differences leads to the first one that shows up there.
	const first = (p, w) => result.groups.findIndex(x => x.paths.includes(p) && x.widths.includes(w))
	const links = isUrl(before) || isUrl(after)
	const rows = g.paths.map(p => {
		const open = [['old', before], ['new', after]].filter(([, base]) => isUrl(base)).map(([t, base]) => `<a href="${esc(new URL(p, base).href)}">${t}</a>`).join(' · ')
		const cells = g.widths.map(w => {
			const v = g.view(p, w), i = first(p, w)
			return `<td class="${v.severity}">${v.severity !== 'ok' && i >= 0 ? `<a href="#diff-${i + 1}">${v.label}</a>` : v.label}</td>`
		})
		return `<tr><td><code>${esc(p)}</code></td>${cells.join('')}${links ? `<td class="open">${open}</td>` : ''}</tr>`
	})
	const table = `<div class="box"><table><tr><th>Page</th>${g.widths.map(w => `<th>${w} px</th>`).join('')}${links ? '<th></th>' : ''}</tr>${rows.join('')}</table></div>`
	const diffs = result.groups.slice(0, 60).map((x, i) => {
		const shots = pictures(x)
		return `<article class="diff ${x.severity}" id="diff-${i + 1}"><h3>${STATUS[x.severity][0]} ${esc(who(x))}</h3><div class="what">${x.texts.slice(0, 4).map(esc).join('<br>')}</div><div class="where">${esc(where(x))}</div>${shots.length ? `<div class="shots">${shots.map(([label, src]) => `<figure><figcaption>${label}</figcaption>${src ? `<img src="${src}" alt="${label}">` : '<em>not available</em>'}</figure>`).join('')}</div>` : ''}</article>`
	})
	const more = result.groups.length > 60 ? `<p class="none">And ${result.groups.length - 60} more, listed in report.json.</p>` : ''
	const rest = result.picked?.skipped ?? []
	const tiles = [[g.paths.length, rest.length ? `pages checked, of ${g.paths.length + rest.length}` : 'pages checked'], [g.widths.length, 'screen widths'], [result.pages.length, 'views compared'], [result.groups.length, result.groups.length === 1 ? 'difference' : 'differences']]
	const when = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${icon} ${esc(name || text)}</title><style>${CSS}</style></head><body>
<div class="bar"><div class="wrap"><span><b>update-guard</b> report</span><a href="${HOME}">update-guard ${VERSION}</a></div></div>
<main class="wrap"><section class="hero"><span class="verdict ${result.status}">${icon} ${esc(text)}</span><h1>${esc(name || 'Before and after')}</h1>
<dl class="meta"><dt>Old version</dt><dd>${site(before)}</dd><dt>New version</dt><dd>${site(after)}</dd><dt>Checked</dt><dd>${when}</dd></dl>
<div class="tiles">${tiles.map(([n, t]) => `<div class="tile"><b>${n}</b><span>${t}</span></div>`).join('')}</div></section>
<h2>Pages</h2>${table}
<h2>Differences${result.groups.length ? ` (${result.groups.length})` : ''}</h2>${diffs.join('') || '<p class="none">None. Every page looks and works the same as before.</p>'}${more}
${rest.length ? `<h2>Also covered (${rest.length})</h2><p class="lead">Built from the same blocks as the pages above, so they weren't opened separately.</p><ul class="chips">${rest.map(p => `<li>${isUrl(after) ? `<a href="${esc(new URL(p, after).href)}"><code>${esc(p)}</code></a>` : `<code>${esc(p)}</code>`}</li>`).join('')}</ul>` : ''}
<footer><details><summary>What this test checks</summary><p>${esc(SCOPE)}</p></details><p>Knock-on changes left out: ${result.pages.reduce((s, p) => s + p.consequences, 0)} (elements only pushed aside by a difference above).</p><p>Made by <a href="${HOME}">update-guard</a> ${VERSION}.</p></footer></main></body></html>`
}

export function writeReport(dir, result, before, after, name = '', sites = {}) {
	fs.mkdirSync(dir, { recursive: true })
	const cache = new Map()
	const shot = (map, key, tag) => {
		const id = tag + key
		if (!cache.has(id)) cache.set(id, map.get(key)?.png ? decode(map.get(key).png) : null)
		return cache.get(id)
	}
	const pictures = g => {
		const f = g.sample, key = `${f.width} ${f.path}`
		if (f.kind === 'page') return []
		return [['Before', outlined(shot(before, key, 'b'), f.before)], ['After', outlined(shot(after, key, 'a'), f.after)]].map(([label, png]) => [label, png && 'data:image/png;base64,' + png.toString('base64')])
	}
	fs.writeFileSync(path.join(dir, 'index.html'), page(result, name, pictures, { before: sites.before ?? '', after: sites.after ?? '' }))
	fs.writeFileSync(path.join(dir, 'mail.html'), mail(result, name))
	fs.writeFileSync(path.join(dir, 'report.md'), toMarkdown(result, name))
	fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify({ status: result.status, name, groups: result.groups.map(({ sample, ...g }) => g) }, null, '\t'))
}
