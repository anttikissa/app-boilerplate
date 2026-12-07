// Serves the web client build, the public agent guides (/llms.txt, /api.md) and 404 for unknown paths.
import { config } from './config'

const root = config.dist
const page = Bun.file(`${root}/index.html`)
const guide = Bun.file(`${root}/llms.txt`)
const serviceDoc = { link: '</llms.txt>; rel="service-doc"' }

// The web client's routes; each serves the page.
const clientRoute = /^\/(?:|c\/[0-9a-z]+|settings)$/

export async function requireBuild() {
	if (!(await page.exists()))
		throw new Error(`${root.split('/').at(-1)}/ not found. Run ./build${config.prod ? ' --prod' : ''}.`)
}

export async function serveStatic(req: Request, path: string) {
	if (path === '/' && (req.headers.get('accept') ?? '').includes('text/markdown') && (await guide.exists()))
		return new Response(guide, { headers: { 'content-type': 'text/markdown; charset=utf-8', ...serviceDoc } })
	if (clientRoute.test(path))
		return new Response(page, {
			headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', ...serviceDoc },
		})
	const file = Bun.file(root + path)
	if (!path.includes('..') && !path.endsWith('/') && (await file.exists())) {
		const type: Record<string, string> =
			path.endsWith('.md') || path.endsWith('.txt') ? { 'content-type': 'text/markdown; charset=utf-8' } : {}
		const cache = path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
		return new Response(file, { headers: { 'cache-control': cache, ...type } })
	}
	return new Response('Not found\n', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
}
