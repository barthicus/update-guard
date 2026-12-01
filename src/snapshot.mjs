// Runs inside the page (serialised by Playwright), so it must not use anything from outside.
// Returns a tree of elements: what each one is, where it is and how it is styled.
export function snapshotPage() {
	const LAYOUT = [
		'display', 'position', 'top', 'right', 'bottom', 'left', 'float', 'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
		'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
		'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'box-sizing', 'flex-direction', 'flex-wrap', 'flex-grow',
		'flex-shrink', 'flex-basis', 'justify-content', 'align-items', 'align-self', 'order', 'row-gap', 'column-gap', 'grid-template-columns',
		'grid-template-rows', 'aspect-ratio', 'overflow-x', 'overflow-y', 'object-fit', 'transform', 'translate', 'scale', 'rotate', 'white-space-collapse', 'text-wrap-mode',
		'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align', 'text-transform',
	]
	const PAINT = [
		'color', 'background-color', 'background-image', 'opacity', 'visibility', 'border-top-color', 'border-right-color', 'border-bottom-color',
		'border-left-color', 'border-top-left-radius', 'border-bottom-right-radius', 'box-shadow', 'filter', 'backdrop-filter', 'mix-blend-mode', 'text-decoration-line',
		'text-shadow', 'z-index', 'clip-path', 'mask-image', 'fill', 'stroke',
	]
	const PROPS = [...LAYOUT, ...PAINT]
	const SKIP = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE', 'SOURCE', 'TRACK'])
	// Bundlers put content hashes into file names; they change on every build and mean nothing here.
	const cleanUrl = u => {
		if (!u || u.startsWith('data:')) return (u || '').slice(0, 40)
		const file = u.split(/[?#]/)[0].split('/').pop()
		const ext = file.match(/\.\w+$/)?.[0] ?? ''
		return file.slice(0, file.length - ext.length).replace(/\.[\w-]{8,}$/, '').replace(/-[\w-]{8}$/, '') + ext
	}
	const cleanCss = v => v.replace(/url\("?([^")]*)"?\)/g, (_, u) => `url(${cleanUrl(u)})`)
	const cleanClass = c => (c || '').split(/\s+/).filter(x => x && !/^astro-|^css-|^sc-|_[\w-]{5,}$/.test(x)).join('.')
	// A 24x24 miniature of what the picture shows: the same for a re-encoded file, different for another picture.
	const thumb = img => {
		try {
			const c = document.createElement('canvas')
			c.width = c.height = 24
			const g = c.getContext('2d', { willReadFrequently: true })
			g.drawImage(img, 0, 0, 24, 24)
			return [...g.getImageData(0, 0, 24, 24).data].filter((_, i) => i % 4 < 3)
		} catch {
			return null
		}
	}
	const styles = el => {
		const m = el.computedStyleMap()
		const out = {}
		for (const p of PROPS) {
			const v = m.get(p)
			out[p] = v == null ? '' : cleanCss(v.toString())
		}
		return out
	}
	const pseudo = (el, which) => {
		const cs = getComputedStyle(el, which)
		if (cs.content === 'none' || cs.content === 'normal' || cs.display === 'none') return null
		const out = { content: cleanCss(cs.content) }
		for (const p of ['display', 'color', 'background-color', 'background-image', 'opacity', 'font-size', 'font-family', 'font-weight', 'border-top-left-radius', 'transform', 'filter']) out[p] = cleanCss(cs.getPropertyValue(p))
		return out
	}
	const walk = (el, inheritedOpacity) => {
		const cs = getComputedStyle(el)
		const r = el.getBoundingClientRect()
		const opacity = inheritedOpacity * Number(cs.opacity)
		const text = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(' ').replace(/\s+/g, ' ').trim()
		const tag = el.tagName.toLowerCase()
		const node = {
			tag,
			id: el.id,
			cls: cleanClass(el.getAttribute('class')),
			text,
			full: (el.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
			name: el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('title') || el.getAttribute('placeholder') || '',
			x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height,
			visible: r.width > 0 && r.height > 0 && cs.visibility === 'visible' && opacity > 0.02,
			style: styles(el),
			before: pseudo(el, '::before'),
			after: pseudo(el, '::after'),
			kids: [],
		}
		if (tag === 'svg') node.markup = el.outerHTML.replace(/ (data-astro-cid-\w+|class|id|style)(="[^"]*")?/g, '').replace(/(url\(#|href="#)[^)"]*/g, '$1')
		if (tag === 'img') node.img = { thumb: thumb(el), src: cleanUrl(el.currentSrc || el.src), broken: el.complete && el.naturalWidth === 0 && !!(el.currentSrc || el.src), nw: el.naturalWidth, nh: el.naturalHeight }
		if (tag === 'a') node.href = (el.getAttribute('href') || '').replace(/^.*\/_astro\/.*$/, '')
		if (tag !== 'svg' && tag !== 'iframe' && tag !== 'video' && tag !== 'canvas') for (const k of el.children) if (!SKIP.has(k.tagName)) node.kids.push(walk(k, opacity))
		return node
	}
	const rootStyle = styles(document.documentElement)
	return {
		title: document.title,
		cssRules: [...document.styleSheets].reduce((n, s) => { try { return n + s.cssRules.length } catch { return n } }, 0),
		rootFontSize: rootStyle['font-size'],
		width: document.documentElement.scrollWidth,
		height: document.documentElement.scrollHeight,
		viewport: innerWidth,
		fonts: [...new Set([...document.fonts].filter(f => f.status === 'error').map(f => f.family.replace(/["']/g, '')))],
		loadedFonts: [...new Set([...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/["']/g, '')))],
		layoutProps: LAYOUT,
		body: walk(document.body, 1),
	}
}
