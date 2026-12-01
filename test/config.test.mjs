import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { applyRules, checkConfig, loadConfig, matches, selectPages } from '../src/config.mjs'

const finding = (type, el = 'obrazek „Map”', severity = 'warning') => ({ type, el, severity })

describe('config', () => {
	it('works with no file at all', () => assert.deepEqual(checkConfig({}).widths, [360, 768, 1440]))
	for (const [name, raw, message] of [
		['a misspelt setting', { wdths: [360] }, /unknown setting "wdths"/],
		['a misspelt check', { checks: { colour: 'off' } }, /unknown check "colour"/],
		['an unknown level', { checks: { cls: 'ignore' } }, /must be one of/],
		['a page without a slash', { pages: ['work'] }, /starting with \//],
		['no pages', { pages: [] }, /"pages"/],
		['an ignore rule that would hide everything', { ignore: [{ page: '/work/*' }] }, /needs "check" or "element"/],
	]) it(`refuses ${name}`, () => assert.throws(() => checkConfig(raw), message))
	it('refuses a missing file', () => assert.throws(() => loadConfig('/nope.json'), /No config file/))
	it('finds all pages and leaves out the excluded ones', () => assert.deepEqual(selectPages(checkConfig({ exclude: ['/drafts/*'] }), ['/', '/work/', '/drafts/a/']), ['/', '/work/']))
	it('never checks nothing and calls it a pass', () => {
		assert.throws(() => selectPages(checkConfig({}), []), /no pages/)
		assert.throws(() => selectPages(checkConfig({ exclude: ['*'] }), ['/']), /no pages/)
		assert.throws(() => selectPages(checkConfig({}), null), /list the pages/)
	})
	it('matches patterns literally except for *', () => {
		assert.ok(matches('/work/*', '/work/a/b/'))
		assert.ok(!matches('/a.b/', '/axb/'))
		assert.ok(!matches('/work/', '/work/x/'))
	})
	it('applies severities and exceptions', () => {
		const c = checkConfig({ checks: { cls: 'error', text: 'off' }, ignore: [{ page: '/contact/', element: '„Map”', check: 'pixels' }] })
		assert.deepEqual(applyRules([finding('cls'), finding('text')], '/', c).map(f => [f.type, f.severity]), [['cls', 'error']])
		assert.equal(applyRules([finding('pixels')], '/contact/', c).length, 0)
		assert.equal(applyRules([finding('pixels')], '/', c).length, 1)
		assert.equal(applyRules([finding('gone')], '/contact/', c).length, 1)
	})
})
