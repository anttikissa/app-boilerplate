// Serve only built assets and let agents discover the guide without a visible link.
import { config } from './config'
const file = (path: string) => Bun.file(config.dist + path)
export async function requireBuild() {
	if (!(await file('/index.html').exists())) throw Error('Run ./build first.')
}
export async function serveStatic(req: Request, path: string) {
	const markdown = req.headers.get('accept')?.includes('text/markdown')
	const headers = new Headers({ vary: 'Accept', link: '</llms.txt>; rel="service-doc"', 'x-robots-tag': 'noindex' })
	if (path === '/') path = markdown ? '/llms.txt' : '/index.html'
	if (path === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n')
	const asset = file(path)
	if (!path.includes('..') && (await asset.exists())) {
		if (path === '/index.html' || path === '/sw.js') headers.set('cache-control', 'no-cache')
		return new Response(asset, { headers })
	}
	if (markdown) headers.set('content-type', 'text/markdown; charset=utf-8')
	return new Response('See [the guide](/llms.txt) and [the API](/api.md).', { status: 404, headers })
}
