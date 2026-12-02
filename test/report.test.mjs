import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toMarkdown } from '../src/report.mjs'

const view = (path, width, findings = []) => ({ path, width, findings, consequences: 0 })
const finding = { severity: 'warning', type: 'style', text: 'wielkość czcionki: 14px → 18px', el: 'link „x” <a>', region: '', path: '/b/', width: 360 }

test('the report has one row per page and one column per width', () => {
	const result = { status: 'warning', pages: [view('/b/', 768), view('/b/', 360, [finding]), view('/', 360), view('/', 768)], groups: [{ severity: 'warning', text: finding.text, texts: [finding.text], elements: [finding.el], paths: ['/b/'], widths: [360], regions: [] }], picked: { skipped: ['/c/', '/d/'] } }
	const md = toMarkdown(result, 'Bump astro')
	assert.match(md, /^## 🟡 Są różnice, sprawdź przed scaleniem: Bump astro\n/)
	assert.match(md, /\| Strona \| 360 px \| 768 px \|\n\| --- \| :-: \| :-: \|\n\| `\/` \| ✅ \| ✅ \|\n\| `\/b\/` \| 🟡 \| ✅ \|/)
	assert.match(md, /link „x” &lt;a>/, 'an element name must not turn into HTML')
	assert.match(md, /Pozostałe strony \(2\)[\s\S]*`\/c\/`, `\/d\/`/)
	assert.match(md, /<details><summary>Co sprawdza ten test<\/summary>/)
})

test('a clean run says the update can go in', () => {
	const md = toMarkdown({ status: 'ok', pages: [view('/', 360)], groups: [] })
	assert.match(md, /^## ✅ Aktualizacja może wejść\n/)
	assert.doesNotMatch(md, /Pozostałe strony/)
})
