// Turns a matched pair of pages into findings, keeping causes and dropping their consequences: a bigger heading pushes
// everything below it down, and only the heading is worth reporting.
import { find, kindKey, label, propName, region } from './describe.mjs'

const INHERITED = new Set(['font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align', 'text-transform', 'color', 'visibility', 'white-space-collapse', 'text-wrap-mode', 'fill', 'stroke', 'text-shadow'])
const SIDES = /^(margin|padding|border)-(top|right|bottom|left)(-(width|color))?$/
const FONT = new Set(['font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-transform'])
const px = v => (/^-?[\d.]+px$/.test(v) ? parseFloat(v) : null)
const near = (a, b) => Math.abs(a - b) <= 0.015 * Math.max(1, Math.abs(b))
const SIDE_NAMES = { top: 'top', right: 'right', bottom: 'bottom', left: 'left' }
const round = n => Math.round(n * 10) / 10

const NUM = /-?\d*\.?\d+(?:e-?\d+)?/g
/** Two values of the same shape whose numbers all satisfy `test`. */
const sameShape = (x, y, test) => {
	if (x.replace(NUM, '#') !== y.replace(NUM, '#')) return false
	const a = x.match(NUM) ?? [], b = y.match(NUM) ?? []
	return a.length > 0 && a.every((n, i) => test(Number(n), Number(b[i])))
}
// Rounding: a tenth of a pixel, or a colour nobody could tell apart.
const same = (x, y) => x === y || (px(x) !== null ? px(y) !== null && Math.abs(px(x) - px(y)) < 0.1 : sameShape(x, y, (a, b) => Math.abs(a - b) <= 0.004 + 0.005 * Math.abs(a)))
const scaled = (x, y, r) => sameShape(x, y, (a, b) => a === b || Math.abs(a * r - b) <= 0.02 * Math.abs(b) + 0.06)

const changesOf = (x, y) => Object.keys(x).filter(p => !same(x[p], y[p])).map(p => ({ prop: p, from: x[p], to: y[p] }))

const ratio = c => { const a = px(c?.from ?? ''), b = px(c?.to ?? ''); return a && b ? b / a : null }

/** Style changes that start at this element (not inherited, not merely scaled by a font-size change). */
function ownStyleChanges(p, rootRatio) {
	const all = changesOf(p.a.style, p.b.style)
	const parentChanges = new Map((p.parent?.allStyle ?? []).map(c => [c.prop, c]))
	p.allStyle = all
	const self = new Map(all.map(c => [c.prop, c]))
	const sizeRatio = ratio(self.get('font-size'))
	const colour = self.get('color')
	return all.filter(c => {
		const up = parentChanges.get(c.prop)
		if (INHERITED.has(c.prop) && up && up.from === c.from && up.to === c.to) return false
		const r = ratio(c)
		if (r && rootRatio && near(r, rootRatio)) return false // rem
		if (c.prop === 'font-size') return !(r && ratio(up) && near(r, ratio(up))) // em
		if (!r && sizeRatio && scaled(c.from, c.to, sizeRatio)) return false // shadows and filters in em
		if (r && sizeRatio && near(r, sizeRatio)) return false // em of the element's own font size
		if (INHERITED.has(c.prop) && r && ratio(up) && near(r, ratio(up))) return false
		if (colour && /color$|^fill$|^stroke$/.test(c.prop) && c.prop !== 'color' && c.from === colour.from && c.to === colour.to) return false // currentColor
		return true
	})
}

function pseudoChanges(x, y, name) {
	if (!x && !y) return []
	if (!x) return [{ prop: name, text: `${name} decoration appeared` }]
	if (!y) return [{ prop: name, text: `${name} decoration disappeared` }]
	return changesOf(x, y).map(c => ({ ...c, prop: c.prop, text: `${name} decoration: ${propName(c.prop)} ${short(c.from)} → ${short(c.to)}` }))
}

const short = v => (v.length > 60 ? v.slice(0, 59) + '…' : v || 'none')
const styleText = changes => {
	const out = []
	const groups = new Map()
	for (const c of changes) {
		const m = c.prop.match(SIDES)
		const corner = /^border-(top-left|bottom-right)-radius$/.test(c.prop)
		const key = m ? `${m[1]}${m[3] ?? ''}|${c.from}|${c.to}` : corner ? `border-radius|${c.from}|${c.to}` : c.prop
		if (!groups.has(key)) groups.set(key, { ...c, name: m ? m[1] + (m[3] ?? '') : corner ? 'border-radius' : c.prop, sides: [] })
		if (m) groups.get(key).sides.push(SIDE_NAMES[m[2]])
	}
	for (const g of groups.values()) out.push(`${propName(g.name)}${g.sides.length && g.sides.length < 4 ? ` (${g.sides.join(', ')})` : ''}: ${short(g.from)} → ${short(g.to)}`)
	return out
}

const movement = (dx, dy) => [Math.abs(dy) >= 1 && `${round(Math.abs(dy))} px ${dy > 0 ? 'down' : 'up'}`, Math.abs(dx) >= 1 && `${round(Math.abs(dx))} px ${dx > 0 ? 'right' : 'left'}`].filter(Boolean).join(' and ')
const rect = n => n && { x: n.x, y: n.y, w: n.w, h: n.h }
const hasContent = n => n.visible && (n.text || n.img || ['svg', 'video', 'canvas', 'iframe', 'input', 'textarea', 'select'].includes(n.tag) || n.kids.some(hasContent) || n.style['background-image'] !== 'none' || n.style['background-color'] !== 'rgba(0, 0, 0, 0)')

export function diffDom(before, after, root, tolerance = 2) {
	const findings = []
	const add = (severity, type, p, n, text, extra = {}) => findings.push({ severity, type, el: label(n), kind: kindKey(n), region: region(p), text, before: rect(p.a), after: rect(p.b), ...extra })
	const rootRatio = ratio({ from: before.rootFontSize, to: after.rootFontSize })
	if (rootRatio && Math.abs(rootRatio - 1) > 0.001) add('warning', 'style', root, root.a, `${propName('font-size')} of the whole page (html): ${before.rootFontSize} → ${after.rootFontSize}`)

	// 1. What changed at each element by itself.
	const pairs = []
	const collect = (p, hidden) => {
		p.depth = (p.parent?.depth ?? -1) + 1
		p.dx = p.b.x - p.a.x
		p.dy = p.b.y - p.a.y
		p.dw = p.b.w - p.a.w
		p.dh = p.b.h - p.a.h
		p.style = ownStyleChanges(p, rootRatio && Math.abs(rootRatio - 1) > 0.001 ? rootRatio : null)
		p.pseudo = [...pseudoChanges(p.a.before, p.b.before, '::before'), ...pseudoChanges(p.a.after, p.b.after, '::after')]
		const inheritedPseudo = new Set(p.allStyle.map(c => c.prop))
		p.pseudo = p.pseudo.filter(c => !(c.from && inheritedPseudo.has(c.prop) && INHERITED.has(c.prop)))
		p.hidden = hidden
		p.gone = p.a.visible && !p.b.visible && hasContent(p.a)
		p.appeared = !p.a.visible && p.b.visible && hasContent(p.b)
		p.textChanged = p.a.text !== p.b.text
		p.thumbDiff = p.a.img?.thumb && p.b.img?.thumb && !p.a.img.broken && !p.b.img.broken ? p.a.img.thumb.reduce((s, v, i) => s + Math.abs(v - p.b.img.thumb[i]), 0) / (p.a.img.thumb.length * 255) : 0
		p.iconChanged = p.a.markup !== p.b.markup
		p.imageChanged = p.a.img && p.b.img && p.a.img.src !== p.b.img.src
		p.imageBroke = p.a.img && p.b.img && !p.a.img.broken && p.b.img.broken
		p.lost = p.removed.filter(hasContent)
		p.gained = p.added.filter(hasContent)
		p.layoutCause = p.gone || p.appeared || p.textChanged || p.imageBroke || p.removed.length || p.added.length || p.pseudo.length || p.style.some(c => before.layoutProps.includes(c.prop))
		pairs.push(p)
		for (const k of p.kids) collect(k, hidden || p.gone)
	}
	collect(root, false)
	for (const p of [...pairs].reverse()) {
		p.resized = Math.abs(p.dw) >= tolerance || Math.abs(p.dh) >= tolerance
		p.causeBelow = p.kids.some(k => k.layoutCause || k.causeBelow)
	}
	// Elements taken out of one parent and put into another are moves, not a loss plus an addition.
	const lost = pairs.flatMap(p => p.lost), gained = pairs.flatMap(p => p.gained)
	const twin = n => gained.find(m => !m.taken && m.tag === n.tag && m.full === n.full && m.img?.src === n.img?.src && (n.full || n.img))
	for (const n of lost) { const m = twin(n); if (m) m.taken = n.moved = true }

	// 2. Report it.
	let consequences = 0
	for (const p of pairs) {
		if (p.hidden) continue
		const { a, b } = p
		if (p.gone) {
			const why = b.style.display === 'none' ? 'display: none' : b.style.visibility !== 'visible' ? 'visibility: hidden' : Number(b.style.opacity) <= 0.02 ? 'opacity: 0' : !b.w || !b.h ? `size ${round(b.w)}×${round(b.h)} px` : 'hidden by a parent element'
			add('warning', 'gone', p, a, `disappeared from the page (still in the code, but not visible: ${why})`, { after: p.parent ? rect(p.parent.b) : null })
			continue
		}
		if (p.appeared) add('warning', 'new', p, b, 'appeared (was hidden before)')
		for (const n of p.lost) {
			const pic = n.img ? null : find(n, k => k.img && k.visible)
			add('warning', 'gone', { ...p, a: n, b: null }, n, n.moved ? 'moved to another part of the page' : `disappeared from the page${pic ? `, along with ${label(pic)}` : ''}`, { before: rect(n), after: rect(b) })
		}
		for (const n of p.gained) if (!n.taken) add('warning', 'new', { ...p, a: n, b: n }, n, 'new element appeared', { before: rect(a), after: rect(n) })
		if (p.textChanged) add('warning', 'text', p, a, `text changed: “${short(a.text)}” → “${short(b.text)}”`)
		if (p.imageBroke) add('error', 'image', p, a, 'image fails to load (empty or broken file)')
		else if (p.thumbDiff > 0.03 && !p.imageChanged) add('warning', 'image', p, a, `shows something else under the same file name (${Math.round(p.thumbDiff * 100)}% different)`)
		if (p.iconChanged) add('warning', 'image', p, a, 'icon drawing changed (SVG)')
		if (!p.imageBroke && p.imageChanged) add('warning', 'image', p, a, `different image file: ${a.img.src} → ${b.img.src}`)
		if (p.a.href !== undefined && p.a.href !== p.b.href) add('warning', 'link', p, a, `link points elsewhere: ${short(a.href)} → ${short(b.href ?? '')}`)
		const shown = a.visible && b.visible
		const rx = p.dx - (p.parent?.dx ?? 0), ry = p.dy - (p.parent?.dy ?? 0)
		const moved = Math.abs(rx) >= tolerance || Math.abs(ry) >= tolerance
		if (p.style.length && (shown || p.kids.some(k => k.a.visible))) {
			const text = styleText(p.style)
			const layout = p.style.some(c => before.layoutProps.includes(c.prop))
			const geometry = layout ? [moved && !p.style.every(c => FONT.has(c.prop)) && `moved ${movement(rx, ry)}`, p.resized && `size ${round(a.w)}×${round(a.h)} → ${round(b.w)}×${round(b.h)} px`].filter(Boolean) : []
			// Computed values that differ but draw nothing different are not worth a person's time.
			if (text.length) add('warning', p.style.some(c => FONT.has(c.prop)) ? 'font' : layout ? 'layout' : 'style', p, a, text.join('; ') + (geometry.length ? ` (${geometry.join(', ')})` : ''), { visual: !layout, geometry: geometry.length > 0, sig: [...new Set(p.style.map(c => `${c.prop.replace(SIDES, '$1$3').replace(/-(top-left|bottom-right)-radius/, '-radius')}→${c.to}`))].sort().join(';'), change: styleText(p.style.map(c => ({ ...c }))).map(t => t.replace(/: .* → /, ' → ')).join('; ') })
		}
		for (const c of p.pseudo) add('warning', 'style', p, a, c.text)
		if (!shown || !p.parent || p.layoutCause) continue

		const family = p.parent.kids.filter(k => k !== p)
		const explainedByParent = p.parent.layoutCause || p.parent.resized
		const explainedBySiblings = family.some(k => k.layoutCause || k.causeBelow || k.resized)
		if (moved) {
			if (explainedByParent || explainedBySiblings || p.causeBelow) consequences++
			else if (family.some(k => k.reportedMove && Math.abs(k.reportedMove[0] - rx) < 1 && Math.abs(k.reportedMove[1] - ry) < 1)) consequences++
			else {
				p.reportedMove = [rx, ry]
				add('warning', 'move', p, a, `moved ${movement(rx, ry)}`)
			}
		}
		if (p.resized && !moved) {
			const ancestorCause = (() => { for (let q = p.parent; q; q = q.parent) if (q.layoutCause) return true })()
			if (p.causeBelow || ancestorCause || explainedBySiblings || p.kids.some(k => k.resized && k.a.visible) || p.parent.resizeReported) consequences++
			else {
				p.resizeReported = true
				add('warning', 'size', p, a, `resized ${round(a.w)}×${round(a.h)} → ${round(b.w)}×${round(b.h)} px with no change in style${a.text ? ' (the text wraps differently or another font is used)' : ''}`)
			}
		}
	}
	// A font change of the whole page moves and resizes everything; only the font itself is the news.
	const shownPairs = pairs.filter(p => p.a.visible && !p.hidden)
	const lostFont = after.fonts.some(f => !before.fonts.includes(f)) || before.loadedFonts.some(f => !after.loadedFonts.includes(f))
	const pageFont = lostFont || pairs.some(p => p.depth <= 2 && p.style.some(c => FONT.has(c.prop))) || (rootRatio && Math.abs(rootRatio - 1) > 0.001)
	let kept = findings
	// (lengths given in ch or ex follow the font too)
	if (pageFont) kept = findings.filter(f => !['move', 'size'].includes(f.type) && !(f.sig && f.sig.split(';').every(s => /^(max-|min-)?(width|height)→[\d.]+px$/.test(s))))
	// Most of the page changed at once: one message, not hundreds.
	const restyled = shownPairs.filter(p => p.style.length).length
	const massive = restyled > 20 && restyled / shownPairs.length > 0.35
	if (massive || (before.cssRules > 20 && after.cssRules < before.cssRules / 3)) {
		const rules = after.cssRules < before.cssRules / 2 ? `; CSS rules: ${before.cssRules} → ${after.cssRules}, styles fail to load` : ''
		kept = kept.filter(f => f.severity === 'error')
		kept.unshift({ severity: 'error', type: 'massive', el: 'whole page', kind: 'page', region: '', text: `the look of the whole page changed: ${restyled} of ${shownPairs.length} elements have different styles${rules}` })
		return { findings: kept, pairs, consequences: consequences + findings.length, massive: true, pageFont }
	}
	return { findings: kept, pairs, consequences: consequences + findings.length - kept.length, pageFont }
}

/** Page-level checks: does it work at all, errors, fonts, title, layout shift. */
export function diffPage(b, a, options) {
	const out = []
	const add = (severity, type, text, el = 'whole page') => out.push({ severity, type, el, kind: 'page', region: '', text })
	if (b.status < 400 && (a.status >= 400 || a.status === 0)) add('error', 'page', a.status ? `page returns HTTP ${a.status}` : 'page does not open')
	const known = new Set(b.errors.map(e => e.type + e.text))
	for (const e of a.errors) {
		if (known.has(e.type + e.text)) continue
		known.add(e.type + e.text)
		add('error', e.type, { js: 'new JavaScript error: ', resource: 'file fails to load: ', console: 'new console error: ', fatal: 'page failed to load: ' }[e.type] + e.text)
	}
	if (b.dom && a.dom) {
		if (b.dom.title !== a.dom.title) add('warning', 'text', `page title changed: “${b.dom.title}” → “${a.dom.title}”`)
		for (const f of a.dom.fonts) if (!b.dom.fonts.includes(f)) add('error', 'font', `font “${f}” fails to load`)
		for (const f of b.dom.loadedFonts) if (!/fallback/i.test(f) && !a.dom.loadedFonts.includes(f) && !a.dom.fonts.includes(f)) add('warning', 'font', `page no longer uses font “${f}”`)
		if (a.dom.width > a.dom.viewport + 1 && b.dom.width <= b.dom.viewport + 1) add('warning', 'overflow', `page is ${a.dom.width - a.dom.viewport} px wider than the screen (it scrolls sideways)`)
	}
	const rise = a.cls.value - b.cls.value
	if (rise >= options.clsRise) add('warning', 'cls', `CLS ${b.cls.value.toFixed(3)} → ${a.cls.value.toFixed(3)}${a.cls.value > 0.1 ? ' (above Google’s 0.1 threshold)' : ''}; shifting while loading: ${a.cls.sources.join(', ') || 'unidentified element'}`)
	return out
}
