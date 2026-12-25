// Serve only built assets and let agents discover the guide without a visible link.
import { resolve } from 'node:path'
import { config } from './config'
const root = resolve(config.dist)
const file = (path: string) => Bun.file(resolve(root, `.${path}`))
const inlineScriptHashes = (html: string) =>
	[...html.matchAll(/<script(?![^>]*\b(?:src|type)=)[^>]*>([\s\S]*?)<\/script>/gi)].map(
		(m) => `'sha256-${new Bun.CryptoHasher('sha256').update(m[1]!).digest('base64')}'`,
	)
export async function requireBuild() {
	if (!(await file('/index.html').exists())) throw Error('Run ./build first.')
}
export async function serveStatic(req: Request, path: string) {
	const markdown = req.headers.get('accept')?.includes('text/markdown')
	const headers = new Headers({
		vary: 'Accept',
		link: '</llms.txt>; rel="service-doc"',
		'x-robots-tag': 'noindex',
		'x-content-type-options': 'nosniff',
		'referrer-policy': 'same-origin',
		'x-frame-options': 'DENY',
		...(config.prod && !config.test ? { 'strict-transport-security': 'max-age=31536000' } : {}),
	})
	if (path === '/') path = markdown ? '/llms.txt' : '/index.html'
	if (path === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers })
	const full = resolve(root, `.${path}`)
	const asset = Bun.file(full)
	if (full.startsWith(`${root}/`) && !path.endsWith('/') && (await asset.exists())) {
		if (path === '/index.html') {
			const html = await asset.text()
			const hashes = inlineScriptHashes(html)
			const scriptSrc = hashes.length ? ` script-src 'self' ${hashes.join(' ')};` : ''
			headers.set('cache-control', 'no-store')
			headers.set(
				'content-security-policy',
				`default-src 'self';${scriptSrc} style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
			)
			headers.set('content-type', 'text/html; charset=utf-8')
			return new Response(html, { headers })
		} else if (path.startsWith('/assets/')) headers.set('cache-control', 'public, max-age=31536000, immutable')
		else if (path === '/sw.js' || path === '/manifest.webmanifest') headers.set('cache-control', 'no-cache')
		return new Response(asset, { headers })
	}
	if (markdown) headers.set('content-type', 'text/markdown; charset=utf-8')
	return new Response('See [the guide](/llms.txt) and [the API](/api.md).', { status: 404, headers })
}
