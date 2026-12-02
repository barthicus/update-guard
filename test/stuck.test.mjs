import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { captureSite, launch } from '../src/capture.mjs'
import { serve } from '../src/serve.mjs'

describe('a page that stops answering', () => {
	let browser, site, dir
	before(async () => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'update-guard-stuck-'))
		// Loops forever as soon as the page is scrolled, which is what settle() does first.
		fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>x</title><body style="height:3000px"><script>addEventListener("scroll", () => { for (;;) {} })</script>')
		site = await serve(dir)
		browser = await launch()
	})
	after(async () => {
		await browser.close()
		site.close()
		fs.rmSync(dir, { recursive: true, force: true })
	})
	it('ends with an error instead of waiting forever', async () => {
		const t = Date.now()
		const out = await captureSite(browser, site.origin, { pages: ['/'], widths: [360], timeout: 2000 })
		const view = out.get('360 /')
		assert.ok(view.errors.some(e => e.type === 'fatal' && /did not finish/.test(e.text)), JSON.stringify(view.errors))
		assert.ok(Date.now() - t < 30_000)
	})
})
