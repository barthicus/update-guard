// Polish names for elements and properties.
const TAGS = { h1: 'nagłówek', h2: 'nagłówek', h3: 'nagłówek', h4: 'nagłówek', img: 'obrazek', svg: 'ikona', video: 'wideo', canvas: 'canvas', a: 'link', button: 'przycisk', p: 'akapit', li: 'pozycja listy', ul: 'lista', ol: 'lista', input: 'pole', textarea: 'pole', select: 'pole', form: 'formularz', nav: 'nawigacja', header: 'nagłówek strony', footer: 'stopka', section: 'sekcja', article: 'karta', iframe: 'ramka', main: 'główna treść', body: 'cała strona' }
const PROPS = {
	'font-size': 'wielkość czcionki', 'font-family': 'krój czcionki', 'font-weight': 'grubość czcionki', 'font-style': 'pochylenie czcionki', 'line-height': 'interlinia', 'letter-spacing': 'odstępy między literami',
	'text-align': 'wyrównanie tekstu', 'text-transform': 'wielkie/małe litery', color: 'kolor tekstu', 'background-color': 'kolor tła', 'background-image': 'tło (obraz lub gradient)', opacity: 'przezroczystość', 'box-shadow': 'cień',
	display: 'sposób wyświetlania (display)', position: 'pozycjonowanie', transform: 'transformacja', 'border-radius': 'zaokrąglenie rogów', 'border-color': 'kolor ramki', 'border-width': 'grubość ramki', margin: 'margines', padding: 'odstęp wewnętrzny (padding)',
	'grid-template-columns': 'kolumny siatki', 'justify-content': 'rozmieszczenie w poziomie', 'align-items': 'wyrównanie elementów', 'row-gap': 'odstęp między wierszami', 'column-gap': 'odstęp między kolumnami', 'text-decoration-line': 'podkreślenie', 'object-fit': 'kadrowanie obrazu', width: 'szerokość', height: 'wysokość',
}
export const propName = p => PROPS[p] ?? p

const cut = (s, n = 48) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)

export function label(n) {
	const kind = TAGS[n.tag] ?? (n.cls.match(/\b(btn|button)\b/) ? 'przycisk' : 'element')
	const name = n.tag === 'body' ? '' : n.text || n.name || (n.full.length <= 60 ? n.full : cut(n.full)) || n.img?.src || ''
	const code = n.tag === 'body' ? '' : ` <${n.tag}${n.id ? '#' + n.id : n.cls ? '.' + n.cls.split('.')[0] : ''}>`
	const file = n.img && name !== n.img.src ? ` (${n.img.src})` : ''
	return `${kind}${name ? ` „${cut(name)}”` : ''}${file}${code}`
}

export const kindKey = n => `${n.tag}.${n.cls.split('.')[0]}`

/** The closest named region of the page: a heading of the enclosing section, or its tag. */
export function region(pair) {
	for (let p = pair; p; p = p.parent) {
		const n = p.a ?? p.b
		if (n.tag === 'nav' || (n.tag === 'header' && p.parent?.a?.tag === 'body')) return 'góra strony'
		if (n.tag === 'footer') return 'stopka'
		if (n.tag === 'section') {
			const h = find(n, k => /^h[1-3]$/.test(k.tag))
			return n.id || h ? `sekcja ${h ? `„${cut(h.full, 36)}”` : '#' + n.id}` : 'sekcja'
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
