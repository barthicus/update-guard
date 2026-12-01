import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.avif': 'image/avif', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.json': 'application/json', '.ico': 'image/x-icon' }

/** Static server for a build folder, on a free port of localhost only. */
export function serve(dir) {
	const root = path.resolve(dir)
	const server = http.createServer((req, res) => {
		let file = path.join(root, path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)))
		let status = 200
		if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html')
		if (!fs.existsSync(file) && fs.existsSync(file + '.html')) file += '.html'
		if (!file.startsWith(root) || !fs.existsSync(file)) {
			status = 404
			file = path.join(root, '404.html')
			if (!fs.existsSync(file)) return res.writeHead(404).end('not found')
		}
		res.writeHead(status, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
		fs.createReadStream(file).pipe(res)
	})
	return new Promise(ok => server.listen(0, '127.0.0.1', () => ok({ origin: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })))
}

/** Pages of a static build, from its folders (404 and machine-readable files excluded). */
export function listPages(dir) {
	const out = []
	const walk = (d, base) => {
		for (const e of fs.readdirSync(d, { withFileTypes: true })) {
			if (e.isDirectory() && !e.name.startsWith('_')) walk(path.join(d, e.name), `${base}${e.name}/`)
			else if (e.name === 'index.html') out.push(base)
			else if (e.name.endsWith('.html') && e.name !== '404.html') out.push(base + e.name)
		}
	}
	walk(path.resolve(dir), '/')
	return out.sort()
}
