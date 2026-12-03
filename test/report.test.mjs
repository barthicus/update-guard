import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toMarkdown } from '../src/report.mjs'

const view = (path, width, findings = []) => ({ path, width, findings, consequences: 0 })
const finding = { severity: 'warning', type: 'style', text: 'font size: 14px → 18px', el: 'link “x” <a>', region: '', path: '/b/', width: 360 }

test('the report has one row per page and one column per width', () => {
	const result = { status: 'warning', pages: [view('/b/', 768), view('/b/', 360, [finding]), view('/', 360), view('/', 768)], groups: [{ severity: 'warning', text: finding.text, texts: [finding.text], elements: [finding.el], paths: ['/b/'], widths: [360], regions: [] }], picked: { skipped: ['/c/', '/d/'] } }
	const md = toMarkdown(result, 'Bump astro')
	assert.match(md, /^## 🟡 Changes found, review before merging: Bump astro\n/)
	assert.match(md, /\| Page \| 360 px \| 768 px \|\n\| --- \| :-: \| :-: \|\n\| `\/` \| ✅ \| ✅ \|\n\| `\/b\/` \| 🟡 1 \| ✅ \|/)
	assert.match(md, /1 difference on 1 of 2 pages checked\./)
	assert.match(md, /link “x” &lt;a>/, 'an element name must not turn into HTML')
	assert.match(md, /2 more pages use the same building blocks[\s\S]*`\/c\/`, `\/d\/`/)
	assert.match(md, /<details><summary>What this test checks<\/summary>/)
})

test('a clean run says the update can go in', () => {
	const md = toMarkdown({ status: 'ok', pages: [view('/', 360)], groups: [] })
	assert.match(md, /^## ✅ No changes found\n/)
	assert.doesNotMatch(md, /more pages? uses?/)
})
