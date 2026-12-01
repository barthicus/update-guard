import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { guard } from '../src/compare.mjs'
import { serve } from '../src/serve.mjs'

export const swap = (from, to) => html => {
	const out = html.replace(from, to)
	if (out === html) throw new Error(`The mutation changed nothing: ${from}`)
	return out
}

export const css = rules => swap('</head>', `<style>${rules}</style></head>`)

/** Runs the guard on a site and a copy of it with `file` mutated. */
export async function runMutation(browser, site, file, mutate, config) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'update-guard-'))
	fs.cpSync(site, dir, { recursive: true })
	if (mutate) fs.writeFileSync(path.join(dir, file), mutate(fs.readFileSync(path.join(dir, file), 'utf8'), dir))
	const [b, a] = [await serve(site), await serve(dir)]
	try {
		return await guard(browser, b.origin, a.origin, { widths: [360, 1280], concurrency: 6, ...config })
	} finally {
		b.close()
		a.close()
		fs.rmSync(dir, { recursive: true, force: true })
	}
}

export const lines = r => r.groups.map(g => `[${g.severity}] ${g.elements.join(' + ')}: ${g.texts.join(' | ')}`)
