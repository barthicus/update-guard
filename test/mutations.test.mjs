import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { guard } from '../src/compare.mjs'
import { launch } from '../src/capture.mjs'
import { css, lines, runMutation, swap } from './harness.mjs'

// [what is broken, how, what the report must say, most findings allowed, severity]
const CASES = [
	['font size of one heading', css('#team h2{font-size:40px}'), /“Our team”.*font size: 32px → 40px/, 1],
	['font family of one paragraph', css('#team p:first-of-type{font-family:Georgia,serif}'), /“Four people in one room.”.*typeface: Arial, sans-serif → Georgia, serif/, 1],
	['font family of the whole page', css('body{font-family:Georgia,serif}'), /whole page.*typeface/, 2],
	['font size of the whole page', css('body{font-size:17px}'), /whole page.*font size: 16px → 17px/, 2],
	['text colour', css('.lead{color:#a00}'), /“We build things.*text color/, 1],
	['picture pushed 10 px down by its margin', css('.photo{margin-top:26px}'), /“The team”.*margin \(top\): 0px → 26px.*moved 10 px down/, 1],
	['picture moved 10 px by position', css('.photo{position:relative;top:10px}'), /“The team”.*moved 10 px down/, 1],
	['picture moved sideways', css('.photo{transform:translateX(14px)}'), /“The team”.*moved 14 px right/, 1],
	['picture removed', swap(/<img class="photo"[^>]*>/, ''), /“The team” \(team.png\).*disappeared from the page/, 1],
	['picture hidden', css('.photo{display:none}'), /“The team”.*not visible: display: none/, 1],
	['picture file missing', swap('src="team.png"', 'src="missing.png"'), /“The team”.*fails to load/, 3, 'error'],
	['same file name, other picture', (html, dir) => { fs.copyFileSync(path.join(dir, 'office2.png'), path.join(dir, 'office.png')); return html }, /“Office”.*shows something else/, 1],
	['picture swapped for another file', swap('src="office.png"', 'src="office2.png"'), /“Office”.*different image file: office.png → office2.png/, 1],
	['picture squashed', css('.photo{height:150px}'), /“The team”.*height: 200px → 150px/, 1],
	['button colour and corners', css('#intro .btn{background:#0a0;border-radius:0}'), /“Start a project”.*background color.*corner radius/, 1],
	['button padding', css('#intro .btn{padding:4px 8px}'), /“Start a project”.*padding/, 1],
	['decoration gone', css('.lead::after{content:none}'), /“We build things.*::after decoration disappeared/, 1],
	['whole section removed', swap(/<section id="team">.*?<\/section>/s, ''), /section.*disappeared from the page, along with image “The team”/, 1],
	['columns collapse', css('.cards{grid-template-columns:1fr}'), /grid columns/, 1],
	['text changed', swap('Four people', 'Five people'), /text changed: “Four people in one room.” → “Five people in one room.”/, 1],
	['link changed', swap('href="/contact"', 'href="/kontakt"'), /link points elsewhere: \/contact → \/kontakt/, 1],
	['page wider than the screen', swap('<footer>', '<div style="width:1600px;height:1px"></div><footer>'), /page is \d+ px wider than the screen/, 2],
	['JavaScript error', swap('</body>', '<script>missingFunction()</script></body>'), /new JavaScript error: missingFunction is not defined/, 1, 'error'],
	['stylesheet missing', swap('</head>', '<link rel="stylesheet" href="/gone.css"></head>'), /file fails to load: 404 \/gone.css/, 1, 'error'],
	['layout shift while loading', swap('</body>', '<script>setTimeout(()=>{const d=document.createElement("div");d.style.height="300px";document.querySelector("main").prepend(d);setTimeout(()=>d.remove(),150)},200)</script></body>'), /CLS 0\.000 → 0\.\d+/, 1],
]

// Changes that must NOT be reported.
const QUIET = [
	['nothing', null],
	['new hash in a file name', (html, dir) => { fs.copyFileSync(path.join(dir, 'office.png'), path.join(dir, 'office.Ab12Cd34.png')); return html.replace('office.png', 'office.Ab12Cd34.png') }],
	['same colour written another way', css('.lead{color:rgb(34 34 34 / 100%)}')],
	['margin that collapses into a bigger one, so nothing moves', css('.photo{margin-top:10px}')],
	['new unused CSS and class names', swap('class="lead"', 'class="lead astro-x1y2z3a4"')],
]

const site = new URL('./fixture', import.meta.url).pathname
let browser
before(async () => { browser = await launch() })
after(() => browser.close())

describe('names what changed', { concurrency: 3 }, () => {
	for (const [name, mutate, expected, max, severity = 'warning'] of CASES) {
		it(name, async () => {
			const r = await runMutation(browser, site, 'index.html', mutate, { pages: ['/index.html'] })
			const out = lines(r)
			assert.ok(out.some(l => expected.test(l)), `expected ${expected}, got:\n${out.join('\n') || '(nothing)'}`)
			assert.ok(out.length <= max, `at most ${max} finding(s), got ${out.length}:\n${out.join('\n')}`)
			assert.equal(r.status, severity)
		})
	}
})
describe('stays quiet', () => {
	for (const [name, mutate] of QUIET) {
		it(name, async () => assert.deepEqual(lines(await runMutation(browser, site, 'index.html', mutate, { pages: ['/index.html'] })), []))
	}
	it('things revealed on scroll, on a slow machine', async () => {
		process.env.UPDATE_GUARD_CPU = '6'
		try {
			assert.deepEqual(lines(await runMutation(browser, site, 'reveal.html', null, { pages: ['/reveal.html'] })), [])
		} finally {
			delete process.env.UPDATE_GUARD_CPU
		}
	})
	it('a page with its own noise (random number), and still sees a real change there', async () => {
		const noisy = await runMutation(browser, site, 'noisy.html', null, { pages: ['/noisy.html'] })
		assert.deepEqual(lines(noisy), [])
		const real = await runMutation(browser, site, 'noisy.html', css('h2{font-size:40px}'), { pages: ['/noisy.html'] })
		assert.ok(lines(real).some(l => /font size/.test(l)), lines(real).join())
	})
})

describe('refuses to pass what it could not see', () => {
	const site2 = handler => new Promise(ok => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => ok({ origin: `http://127.0.0.1:${s.address().port}`, close: () => s.close() })) })
	const config = { pages: ['/'], widths: [1280] }
	const page = (_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<title>Page</title><h1>Hello</h1>')
	const cases = {
		'a redirect to a sign-in page elsewhere': login => (_, res) => res.writeHead(302, { location: login.origin }).end(),
		'401': () => (_, res) => res.writeHead(401, { 'content-type': 'text/html' }).end('<h1>Sign in</h1>'),
		'500': () => (_, res) => res.writeHead(500, { 'content-type': 'text/html' }).end('<h1>Oops</h1>'),
	}
	for (const [name, make] of Object.entries(cases)) {
		it(name, async () => {
			const login = await site2(page), good = await site2(page), bad = await site2(make(login))
			try {
				assert.equal((await guard(browser, good.origin, bad.origin, config)).status, 'error')
				await assert.rejects(guard(browser, bad.origin, bad.origin, config), /old version does not load/)
			} finally {
				for (const s of [login, good, bad]) s.close()
			}
		})
	}
})
