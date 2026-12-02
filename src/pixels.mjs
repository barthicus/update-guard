// What the DOM comparison cannot see: the content of pictures, canvases and gradients, and how text is really drawn.
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import { label, kindKey, region } from './describe.mjs'

export const decode = buf => PNG.sync.read(buf)

export function crop(png, r, pad = 0) {
	const x = Math.max(0, Math.floor(r.x) - pad), y = Math.max(0, Math.floor(r.y) - pad)
	const w = Math.min(png.width - x, Math.ceil(r.w) + 2 * pad), h = Math.min(png.height - y, Math.ceil(r.h) + 2 * pad)
	if (w <= 0 || h <= 0) return null
	const out = new PNG({ width: w, height: h })
	PNG.bitblt(png, out, x, y, w, h, 0, 0)
	return { png: out, x, y }
}

function changed(a, b) {
	const w = Math.min(a.width, b.width), h = Math.min(a.height, b.height)
	const cut = p => (p.width === w && p.height === h ? p : crop(p, { x: 0, y: 0, w, h }).png)
	const diff = new PNG({ width: w, height: h })
	const n = pixelmatch(cut(a).data, cut(b).data, diff.data, w, h, { threshold: 0.12, diffMask: true })
	return { n, w, h, diff }
}

/** Clusters of changed pixels, on a coarse grid. */
function clusters({ w, h, diff }, cell = 24) {
	const cols = Math.ceil(w / cell), rows = Math.ceil(h / cell)
	const grid = new Uint32Array(cols * rows)
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (diff.data[(y * w + x) * 4 + 3]) grid[Math.floor(y / cell) * cols + Math.floor(x / cell)]++
	const seen = new Uint8Array(grid.length), out = []
	for (let i = 0; i < grid.length; i++) {
		if (grid[i] < 4 || seen[i]) continue
		const stack = [i], c = { x0: cols, y0: rows, x1: 0, y1: 0, n: 0 }
		seen[i] = 1
		while (stack.length) {
			const k = stack.pop(), x = k % cols, y = (k - x) / cols
			c.n += grid[k]
			c.x0 = Math.min(c.x0, x); c.x1 = Math.max(c.x1, x); c.y0 = Math.min(c.y0, y); c.y1 = Math.max(c.y1, y)
			for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
				const nx = x + dx, ny = y + dy, j = ny * cols + nx
				if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[j] && grid[j] >= 4) seen[j] = 1, stack.push(j)
			}
		}
		if (c.n >= 40) out.push({ x: c.x0 * cell, y: c.y0 * cell, w: (c.x1 - c.x0 + 1) * cell, h: (c.y1 - c.y0 + 1) * cell, n: c.n })
	}
	return out
}

const inside = (r, n, slack = 26) => n.w && r.x >= n.x - slack && r.y >= n.y - slack && r.x + r.w <= n.x + n.w + slack && r.y + r.h <= n.y + n.h + slack
const overlaps = (r, n) => n && r.x < n.x + n.w && r.x + r.w > n.x && r.y < n.y + n.h && r.y + r.h > n.y

export function diffPixels(before, after, pairs, domFindings) {
	const A = decode(before), B = decode(after)
	const findings = []
	const report = (p, n, share, at) => findings.push({ severity: 'warning', type: 'pixels', el: label(n), kind: kindKey(n), region: region(p), text: `looks different although its styles and position did not change (${share < 1 ? '<1' : Math.round(share)}% of its area changed)`, before: at?.[0] ?? { x: n.x, y: n.y, w: n.w, h: n.h }, after: at?.[1] ?? { x: p.b.x, y: p.b.y, w: p.b.w, h: p.b.h } })
	const geometryChanged = A.height !== B.height || A.width !== B.width || pairs.some(p => p.a.visible && (Math.abs(p.dx) >= 1 || Math.abs(p.dy) >= 1 || Math.abs(p.dw) >= 1 || Math.abs(p.dh) >= 1)) || domFindings.some(f => f.type === 'gone' || f.type === 'new')
	const total = A.width === B.width && A.height === B.height ? changed(A, B) : null
	if (!geometryChanged) {
		const regions = total.n ? clusters(total) : []
		const owners = new Map()
		for (const r of regions) {
			if (domFindings.some(f => overlaps(r, f.before))) continue // already explained
			let best = pairs[0]
			for (const p of pairs) if (p.a.visible && inside(r, p.a) && p.a.w * p.a.h <= best.a.w * best.a.h) best = p
			const o = owners.get(best) ?? []
			o.push(r)
			owners.set(best, o)
		}
		for (const [p, rs] of owners) {
			const n = rs.reduce((s, r) => s + r.n, 0)
			const x = Math.min(...rs.map(r => r.x)), y = Math.min(...rs.map(r => r.y))
			const box = { x, y, w: Math.max(...rs.map(r => r.x + r.w)) - x, h: Math.max(...rs.map(r => r.y + r.h)) - y }
			report(p, p.a, (100 * n) / (p.a.w * p.a.h), [box, box])
		}
	} else {
		// The page shifted, so compare element by element, each at its own place.
		for (const p of pairs) {
			// Pictures and icons are compared by content (miniature, SVG code); the pixels behind a transparent one may differ.
			const leaf = p.a.tag === 'canvas' || (p.a.style['background-image'].includes('url(') && !p.kids.length)
			if (!leaf || !p.a.visible || !p.b.visible || p.hidden || Math.abs(p.dw) >= 1 || Math.abs(p.dh) >= 1) continue
			if (p.style.length || domFindings.some(f => f.before && inside(p.a, f.before, 1) && f.type !== 'layout' && f.type !== 'move')) continue
			const a = crop(A, p.a), b = crop(B, p.b)
			if (!a || !b) continue
			// Moved by a fraction of a pixel: the edges are redrawn, so ask for more than that.
			const { n, w, h } = changed(a.png, b.png)
			const subpixel = Math.abs(p.dx - Math.round(p.dx)) > 0.05 || Math.abs(p.dy - Math.round(p.dy)) > 0.05
			const share = (100 * n) / (w * h)
			if (n >= 40 && share > (subpixel ? 25 : 10)) report(p, p.a, share)
		}
	}
	return { findings, share: total ? (100 * total.n) / (total.w * total.h) : null }
}
