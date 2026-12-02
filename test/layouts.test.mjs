import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { blocksOf, pickByLayout } from '../src/layouts.mjs'
import { checkConfig } from '../src/config.mjs'

const page = body => `<!doctype html><html><head><title>x</title><script>let a = '<div class="fake">'</script></head><body><nav class="nav"><a href="/">Home</a></nav>${body}</body></html>`
const study = extra => page(`<article class="study"><h1>Title</h1><p>Text <b>bold</b></p><img src="a.webp" alt="">${extra}</article>`)

describe('layouts', () => {
	it('reads blocks as an element with its parent, skipping scripts and drawings', () => {
		const b = blocksOf(page('<div class="b a"><svg><g class="inner"></g></svg><br><p>x</p></div>'))
		assert.ok(b.has('body > div.a.b'))
		assert.ok(b.has('div.a.b > p'))
		assert.ok(!b.has('div.a.b > svg > g.inner') && ![...b].some(x => x.includes('inner') || x.includes('fake')))
	})
	it('checks one page of a template, not every page made from it', () => {
		const html = new Map([['/', page('<main class="home"><h1>Hi</h1></main>')], ['/work/a/', study('')], ['/work/b/', study('')], ['/work/c/', study('')]])
		assert.deepEqual(pickByLayout(html).map(p => p.path), ['/work/a/', '/'])
	})
	it('still checks a page with a block no other page has', () => {
		const html = new Map([['/work/a/', study('')], ['/work/b/', study('<video class="cover"></video>')], ['/work/c/', study('')], ['/work/d/', study('<ul class="links"><li>x</li></ul>')]])
		const picked = pickByLayout(html).map(p => p.path)
		assert.ok(picked.includes('/work/b/') && picked.includes('/work/d/') && picked.length === 2, picked.join())
	})
	it('the same element in another place is another block', () => {
		const html = new Map([['/a/', page('<main><img src="x"></main>')], ['/b/', page('<main><figure class="cover"><img src="x"></figure></main>')]])
		assert.equal(pickByLayout(html).length, 2)
	})
	it('accepts "layouts" in the settings', () => assert.equal(checkConfig({ pages: 'layouts' }).pages, 'layouts'))
})
