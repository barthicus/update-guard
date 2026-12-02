import pixelmatch from 'pixelmatch'
import { chromium } from 'playwright-core'
import { PNG } from 'pngjs'
import { snapshotPage } from './snapshot.mjs'

function samePicture(a, b) {
	if (a.equals(b)) return true
	const [x, y] = [PNG.sync.read(a), PNG.sync.read(b)]
	return x.width === y.width && x.height === y.height && pixelmatch(x.data, y.data, null, x.width, x.height, { threshold: 0.12 }) < 40
}

export const launch = () => chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' })

// The whole page, through Chrome directly: its fast PNG encoding takes about a third less time than Playwright's
// screenshot, and the animations it would stop are already finished or cancelled by settle().
// Chrome calls have no time limit of their own: one that doesn't answer in 20 s falls back to Playwright's screenshot.
async function fullPage(cdp, page) {
	let timer
	const fast = (async () => {
		const { cssContentSize: c } = await cdp.send('Page.getLayoutMetrics')
		const clip = { x: 0, y: 0, width: Math.ceil(c.width), height: Math.ceil(c.height), scale: 1 }
		const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, optimizeForSpeed: true, clip })
		return Buffer.from(data, 'base64')
	})()
	const late = new Promise((_, no) => (timer = setTimeout(() => no(new Error('slow')), 20_000)))
	try {
		return await Promise.race([fast, late])
	} catch {
		fast.catch(() => {})
		return page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' })
	} finally {
		clearTimeout(timer)
	}
}

async function settle(page) {
	await page.evaluate(async () => {
		const wait = ms => new Promise(r => setTimeout(r, ms))
		// Wait for drawn frames, not for time: on a slow machine a timer outruns the observers that reveal things on scroll.
		const frames = n => new Promise(r => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : setTimeout(r)); f() })
		// Steps shorter than the window, so every part of the page is seen at least once.
		for (let y = 0; y < document.documentElement.scrollHeight; y += Math.max(300, Math.round(innerHeight * 0.8))) {
			scrollTo({ top: y, behavior: 'instant' })
			await frames(3)
		}
		scrollTo({ top: 0, behavior: 'instant' })
		await frames(10)
		await document.fonts.ready
		// Lazy images: load them all, and wait until each one is decoded (loaded is not yet drawn).
		for (const i of document.images) i.loading = 'eager', (i.decoding = 'sync')
		await Promise.race([Promise.all([...document.images].map(i => i.decode().catch(() => {}))), wait(10_000)])
		document.querySelectorAll('video').forEach(v => { v.pause(); v.removeAttribute('autoplay') })
		await wait(300)
		// Finite animations jump to their end, endless ones to their start: the same frame every time.
		for (const a of document.getAnimations()) {
			try { a.effect.getComputedTiming().endTime === Infinity ? a.cancel() : a.finish() } catch { a.cancel() }
		}
		await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
	})
}

// Layout shift of a first visit, on a slowed-down connection (a fast one hides shifts caused by late fonts and images).
async function measureCls(browser, url, width, opts) {
	const ctx = await newContext(browser, width, opts)
	const page = await ctx.newPage()
	const cdp = await ctx.newCDPSession(page)
	await cdp.send('Network.enable')
	await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 100, downloadThroughput: 1_250_000, uploadThroughput: 500_000 })
	await page.route('**/*', r => (r.request().resourceType() === 'media' ? r.abort() : r.fallback()))
	await page.addInitScript(() => {
		window.__cls = { value: 0, sources: {} }
		new PerformanceObserver(list => {
			for (const e of list.getEntries()) {
				if (e.hadRecentInput) continue
				window.__cls.value += e.value
				for (const s of e.sources) {
					const n = s.node?.nodeType === 1 ? s.node : s.node?.parentElement
					if (!n) continue
					const label = n.getAttribute('aria-label') || n.getAttribute('alt') || (n.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40)
					const key = `${n.tagName.toLowerCase()}${n.id ? '#' + n.id : ''}${label ? ` “${label}”` : ''}`
					window.__cls.sources[key] = (window.__cls.sources[key] || 0) + e.value
				}
			}
		}).observe({ type: 'layout-shift', buffered: true })
	})
	const watchdog = setTimeout(() => ctx.close().catch(() => {}), opts.timeout * 2)
	try {
		await page.goto(url, { waitUntil: 'load', timeout: opts.timeout })
		await page.waitForTimeout(700)
		return await page.evaluate(() => ({ value: window.__cls.value, sources: Object.entries(window.__cls.sources).sort((a, b) => b[1] - a[1]).slice(0, 3).map(s => s[0]) }))
	} catch {
		return { value: 0, sources: [] }
	} finally {
		clearTimeout(watchdog)
		await ctx.close().catch(() => {})
	}
}

async function newContext(browser, width, opts) {
	const ctx = await browser.newContext({ viewport: { width, height: opts.height }, reducedMotion: 'reduce', locale: opts.locale, timezoneId: 'Europe/Warsaw', extraHTTPHeaders: opts.headers, storageState: opts.storageState })
	if (opts.blockExternal) await ctx.route('**/*', r => (r.request().isNavigationRequest() || new URL(r.request().url()).origin === opts.origin || !r.request().url().startsWith('http') ? r.continue() : r.abort()))
	return ctx
}

async function capturePage(browser, origin, path, width, config) {
	const opts = { height: 900, timeout: 30_000, locale: 'en-US', blockExternal: true, ...config, origin }
	const errors = []
	const ctx = await newContext(browser, width, opts)
	const page = await ctx.newPage()
	// For testing the tool itself: UPDATE_GUARD_CPU=6 runs the pages on a processor six times slower.
	if (process.env.UPDATE_GUARD_CPU) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.UPDATE_GUARD_CPU) })
	const clean = s => s.replaceAll(origin, '').replace(/([\w[\]-]+)\.[\w-]{8,}(\.\w+)/g, '$1$2').slice(0, 200)
	page.on('pageerror', e => errors.push({ type: 'js', text: clean(e.message) }))
	page.on('response', r => {
		const own = new URL(r.url()).origin === origin
		if (own && r.status() >= 400 && r.request().resourceType() !== 'document') errors.push({ type: 'resource', text: clean(`${r.status()} ${new URL(r.url()).pathname}`) })
	})
	page.on('requestfailed', r => {
		if (new URL(r.url()).origin === origin && r.failure()?.errorText !== 'net::ERR_ABORTED') errors.push({ type: 'resource', text: clean(`${r.failure()?.errorText} ${new URL(r.url()).pathname}`) })
	})
	page.on('console', m => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push({ type: 'console', text: clean(m.text()) }))
	const out = { path, width, errors, status: 0 }
	// Nothing Playwright runs inside a page has a time limit: a page (or Chrome) that stops answering ends the view
	// with an error instead of the whole run waiting forever.
	const limit = opts.timeout * 4
	let stuck = false
	const watchdog = setTimeout(() => ((stuck = true), ctx.close().catch(() => {})), limit)
	try {
		const res = await page.goto(origin + path, { waitUntil: 'load', timeout: opts.timeout })
		out.status = res?.status() ?? 0
		// A preview behind a sign-in page must not pass as "nothing changed".
		if (new URL(page.url()).origin !== origin) throw new Error(`redirected to another site: ${new URL(page.url()).origin}`)
		if (out.status === 401 || out.status === 403) throw new Error(`access denied (${out.status})`)
		await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;caret-color:transparent!important}video,audio{filter:brightness(0)!important}' })
		await settle(page)
		if (config.mask?.length) await page.addStyleTag({ content: `${config.mask.join(',')}{visibility:hidden!important}` })
		// A full-page screenshot can itself wake the page up (observers see a taller window). Take the elements between two
		// screenshots, and only trust them when both screenshots show the same thing.
		const cdp = await ctx.newCDPSession(page)
		const shot = () => fullPage(cdp, page)
		let png = await shot()
		for (let i = 0; i < 4; i++) {
			await page.waitForTimeout(200)
			out.dom = await page.evaluate(snapshotPage)
			out.png = await shot()
			if (samePicture(png, out.png)) break
			png = out.png
		}
	} catch (e) {
		errors.push({ type: 'fatal', text: stuck ? `the page did not finish in ${limit / 1000} s` : clean(e.message.split('\n')[0]) })
	}
	clearTimeout(watchdog)
	await ctx.close().catch(() => {})
	const clsWidths = [Math.min(...config.widths), Math.max(...config.widths)]
	out.cls = clsWidths.includes(width) ? await measureCls(browser, origin + path, width, opts) : { value: 0, sources: [] }
	return out
}

/** Every page at every width (or only the given views); returns a map keyed `<width> <path>`. */
export async function captureSite(browser, origin, config, views = config.widths.flatMap(w => config.pages.map(p => [w, p])), concurrency = config.concurrency ?? 4) {
	const jobs = [...views], out = new Map()
	await Promise.all(Array.from({ length: concurrency }, async () => {
		for (let j; (j = jobs.shift()); ) {
			const t = Date.now()
			out.set(`${j[0]} ${j[1]}`, await capturePage(browser, origin, j[1], j[0], config))
			// Progress, so that a log shows where a slow run spends its time.
			console.error(`${new URL(origin).host} ${out.size}/${views.length} ${j[0]} px ${j[1]} ${((Date.now() - t) / 1000).toFixed(1)} s`)
		}
	}))
	return out
}
