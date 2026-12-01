// Pairs the elements of two page snapshots, so that "the same" element can be compared before and after.

const strong = n => [n.tag, n.id, n.cls, n.img?.src ?? '', n.full].join('|')
const medium = n => [n.tag, n.id, n.cls].join('|')
const byText = n => n.tag + '|' + n.full + '|' + (n.img?.src ?? '') + '|' + n.name
const weak = n => n.tag

/** Longest common subsequence of two lists under a signature; returns index pairs. */
function lcs(a, b, sig) {
	const A = a.map(sig), B = b.map(sig)
	const t = Array.from({ length: A.length + 1 }, () => new Uint16Array(B.length + 1))
	for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) t[i][j] = A[i] === B[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1])
	const out = []
	for (let i = 0, j = 0; i < A.length && j < B.length; ) {
		if (A[i] === B[j]) out.push([i++, j++])
		else if (t[i + 1][j] >= t[i][j + 1]) i++
		else j++
	}
	return out
}

function align(a, b, sigs) {
	if (!sigs.length || !a.length || !b.length) return []
	const [sig, ...rest] = sigs
	const anchors = lcs(a, b, sig)
	const out = []
	let i0 = 0, j0 = 0
	for (const [i, j] of [...anchors, [a.length, b.length]]) {
		out.push(...align(a.slice(i0, i), b.slice(j0, j), rest))
		if (i < a.length) out.push([a[i], b[j]])
		i0 = i + 1
		j0 = j + 1
	}
	return out
}

/** @returns tree of pairs: { a, b, parent, kids, removed, added } */
export function matchTrees(a, b, parent = null) {
	const pair = { a, b, parent, kids: [], removed: [], added: [] }
	const matched = align(a.kids, b.kids, [strong, medium, byText, weak])
	// The weak pass may pair unrelated elements of the same kind. Two different pictures are not one picture that
	// changed, and neither are two elements with nothing in common.
	const usable = matched.filter(([x, y]) => !unrelated(x, y))
	const usedA = new Set(usable.map(p => p[0])), usedB = new Set(usable.map(p => p[1]))
	// Reordered elements: the rest, paired by content regardless of position.
	const restB = b.kids.filter(k => !usedB.has(k))
	for (const x of a.kids.filter(k => !usedA.has(k))) {
		const y = restB.find(k => !usedB.has(k) && strong(k) === strong(x))
		if (y) usable.push([x, y]), usedA.add(x), usedB.add(y)
	}
	const order = new Map(a.kids.map((k, i) => [k, i]))
	usable.sort((p, q) => order.get(p[0]) - order.get(q[0]))
	pair.kids = usable.map(([x, y]) => matchTrees(x, y, pair))
	pair.removed = a.kids.filter(k => !usedA.has(k))
	pair.added = b.kids.filter(k => !usedB.has(k))
	return pair
}

function unrelated(x, y) {
	if (medium(x) === medium(y) && (x.cls || x.id)) return false
	if (x.img || y.img) return x.img?.src !== y.img?.src && x.name !== y.name
	if (x.id && y.id && x.id !== y.id) return true
	if (byText(x) === byText(y)) return false
	const shareClass = x.cls.split('.').some(c => c && y.cls.split('.').includes(c))
	if (shareClass) return false
	if (x.kids.length && y.kids.length) return x.full.slice(0, 12) !== y.full.slice(0, 12)
	return x.cls !== y.cls || x.kids.length !== y.kids.length
}
