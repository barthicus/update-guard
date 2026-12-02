// Plain names for elements and properties.
const TAGS = { h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', img: 'image', svg: 'icon', video: 'video', canvas: 'canvas', a: 'link', button: 'button', p: 'paragraph', li: 'list item', ul: 'list', ol: 'list', input: 'field', textarea: 'field', select: 'field', form: 'form', nav: 'navigation', header: 'page header', footer: 'footer', section: 'section', article: 'card', iframe: 'embedded frame', main: 'main content', body: 'whole page' }
const PROPS = {
	'font-size': 'font size', 'font-family': 'typeface', 'font-weight': 'font weight', 'font-style': 'font style', 'line-height': 'line height', 'letter-spacing': 'letter spacing',
	'text-align': 'text alignment', 'text-transform': 'letter case', color: 'text color', 'background-color': 'background color', 'background-image': 'background (image or gradient)', opacity: 'opacity', 'box-shadow': 'shadow',
	display: 'display', position: 'positioning', transform: 'transform', 'border-radius': 'corner radius', 'border-color': 'border color', 'border-width': 'border width', margin: 'margin', padding: 'padding',
	'grid-template-columns': 'grid columns', 'justify-content': 'content alignment (justify-content)', 'align-items': 'item alignment (align-items)', 'row-gap': 'row gap', 'column-gap': 'column gap', 'text-decoration-line': 'underline', 'object-fit': 'image fit (object-fit)', width: 'width', height: 'height',
}
export const propName = p => PROPS[p] ?? p

const cut = (s, n = 48) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)

export function label(n) {
	const kind = TAGS[n.tag] ?? (n.cls.match(/\b(btn|button)\b/) ? 'button' : 'element')
	const name = n.tag === 'body' ? '' : n.text || n.name || (n.full.length <= 60 ? n.full : cut(n.full)) || n.img?.src || ''
	const code = n.tag === 'body' ? '' : ` <${n.tag}${n.id ? '#' + n.id : n.cls ? '.' + n.cls.split('.')[0] : ''}>`
	const file = n.img && name !== n.img.src ? ` (${n.img.src})` : ''
	return `${kind}${name ? ` “${cut(name)}”` : ''}${file}${code}`
}

export const kindKey = n => `${n.tag}.${n.cls.split('.')[0]}`

/** The closest named region of the page: a heading of the enclosing section, or its tag. */
export function region(pair) {
	for (let p = pair; p; p = p.parent) {
		const n = p.a ?? p.b
		if (n.tag === 'nav' || (n.tag === 'header' && p.parent?.a?.tag === 'body')) return 'page header'
		if (n.tag === 'footer') return 'footer'
		if (n.tag === 'section') {
			const h = find(n, k => /^h[1-3]$/.test(k.tag))
			return n.id || h ? `section ${h ? `“${cut(h.full, 36)}”` : '#' + n.id}` : 'section'
		}
	}
	return ''
}

export function find(n, test) {
	for (const k of n.kids) {
		if (test(k)) return k
		const deep = find(k, test)
		if (deep) return deep
	}
	return null
}
