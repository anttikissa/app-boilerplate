// Serves the web client build, robots.txt, sitemap.xml, public HTML/Markdown fallbacks, agent guides, and 404s.
import { resolve } from 'node:path'
import { authenticate } from './auth'
import { canSee, mayOpen } from './chat'
import { config } from './config'
import { serveFile } from './files'
import { infoPage, privatePage, publicPage, publicUrls } from './public'

const root = resolve(config.dist)
const page = Bun.file(`${root}/index.html`)
const guide = Bun.file(`${root}/llms.txt`)
const serviceDoc = { link: '</llms.txt>; rel="service-doc"' }
const prodHsts: Record<string, string> =
	config.prod && !config.test ? { 'strict-transport-security': 'max-age=31536000' } : {}
const baseHeaders: Record<string, string> = {
	'x-content-type-options': 'nosniff',
	...prodHsts,
}
const inlineScriptHashes = (html: string) =>
	[...html.matchAll(/<script(?![^>]*\b(?:src|type)=)[^>]*>([\s\S]*?)<\/script>/gi)].map(
		(m) => `'sha256-${new Bun.CryptoHasher('sha256').update(m[1]!).digest('base64')}'`,
	)

const htmlCsp = (html = '') => {
	const hashes = inlineScriptHashes(html)
	const scriptSrc = hashes.length ? ` script-src 'self' ${hashes.join(' ')};` : ''
	return `default-src 'self';${scriptSrc} style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`
}

const htmlSecurityHeaders = (html = ''): Record<string, string> => ({
	...baseHeaders,
	'referrer-policy': 'same-origin',
	'x-frame-options': 'DENY',
	'content-security-policy': htmlCsp(html),
})
const fallbackTemplate =
	'<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>Hello</title></head><body><main id="loading"><!--body--></main></body></html>'

const channelRoute = /^\/c\/([0-9a-z]+)(?:\/t\/([0-9a-z]+))?$/
const wantsMarkdown = (req: Request) => (req.headers.get('accept') ?? '').includes('text/markdown')

export async function requireBuild() {
	if (!(await page.exists()))
		throw new Error(`${root.split('/').at(-1)}/ not found. Run ./build${config.prod ? ' --prod' : ''}.`)
}

const htmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

async function renderHtml(
	meta: { title: string; head: string; body: string },
	extraHeaders: Record<string, string> = {},
) {
	const tpl = (await page.exists()) ? await page.text() : fallbackTemplate
	const html = tpl
		.replace(/<title>[^<]*<\/title>/, () => `<title>${htmlEsc(meta.title)}</title>`)
		.replace('</head>', () => `${meta.head}</head>`)
		.replace('<!--body-->', () => meta.body)
	// no-store: a restored tab or Back must never start an old shell whose /assets/ files a deploy removed.
	return new Response(html, {
		headers: {
			'content-type': 'text/html; charset=utf-8',
			'cache-control': 'no-store',
			...htmlSecurityHeaders(tpl),
			...serviceDoc,
			...extraHeaders,
		},
	})
}

const standaloneStyle =
	':root{color-scheme:light dark}body{font:16px/1.6 system-ui,-apple-system,sans-serif;max-width:680px;margin:0 auto;padding:32px 20px;color:#111;background:#fff}nav{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:28px;font-size:14px}h1{font-size:28px;line-height:1.25;margin:0 0 16px}h2{font-size:18px;line-height:1.3;margin:28px 0 8px}p,ul{margin:0 0 14px}a{color:#1d4ed8}@media(prefers-color-scheme:dark){body{color:#e5e7eb;background:#111315}a{color:#60a5fa}}'

function renderStandaloneHtml(
	meta: { title: string; head: string; body: string },
	extraHeaders: Record<string, string> = {},
) {
	const html = `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${htmlEsc(meta.title)}</title><link rel="service-doc" href="/llms.txt" /><link rel="icon" type="image/svg+xml" href="/icon.svg" />${meta.head}<style>${standaloneStyle}</style></head><body><main>${meta.body}</main></body></html>`
	return new Response(html, {
		headers: {
			'content-type': 'text/html; charset=utf-8',
			'cache-control': 'no-cache',
			...htmlSecurityHeaders(),
			...serviceDoc,
			...extraHeaders,
		},
	})
}

function notFound(req: Request, path: string) {
	if (wantsMarkdown(req)) {
		const body = `# Not Found\n\nThe path \`${path}\` does not exist on this server.\n\n- [Agent guide](/llms.txt)\n- [API reference](/api.md)\n- [Home](/)\n`
		return new Response(body, {
			status: 404,
			headers: { 'content-type': 'text/markdown; charset=utf-8', vary: 'Accept', ...baseHeaders, ...serviceDoc },
		})
	}
	return new Response('Not found\n', {
		status: 404,
		headers: { 'content-type': 'text/plain; charset=utf-8', vary: 'Accept', ...baseHeaders, ...serviceDoc },
	})
}

const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function robotsTxt() {
	const body = config.crawlable
		? `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${config.origin}/sitemap.xml\n`
		: 'User-agent: *\nDisallow: /\nAllow: /llms.txt\nAllow: /api.md\n'
	return new Response(body, {
		headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-cache', ...baseHeaders },
	})
}

function sitemapXml() {
	const urls = publicUrls()
		.map((u) => {
			const lastmod = u.lastmod ? `<lastmod>${xmlEsc(u.lastmod)}</lastmod>` : ''
			return `<url><loc>${xmlEsc(config.origin + u.path)}</loc>${lastmod}</url>`
		})
		.join('')
	const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`
	return new Response(xml, {
		headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'no-cache', ...baseHeaders },
	})
}

// The signed-in user, if any; a bad token counts as none here.
function viewerOf(req: Request) {
	try {
		return authenticate(req)?.user.id ?? null
	} catch {
		return null
	}
}

export async function serveStatic(req: Request, path: string) {
	if (path.startsWith('/files/')) return serveFile(req, path, (name) => mayOpen(name, viewerOf(req)))
	if (path === '/robots.txt') return robotsTxt()
	if (path === '/sitemap.xml') return config.crawlable ? sitemapXml() : notFound(req, path)
	if (path === '/') {
		if (wantsMarkdown(req) && (await guide.exists()))
			return new Response(guide, {
				headers: {
					'content-type': 'text/markdown; charset=utf-8',
					'cache-control': 'no-cache',
					vary: 'Accept',
					...baseHeaders,
					...serviceDoc,
				},
			})
		if (!config.crawlable) return renderHtml(privatePage(), { vary: 'Accept', 'x-robots-tag': 'noindex' })
		return renderHtml(publicPage('/')!, { vary: 'Accept' })
	}
	const channelMatch = channelRoute.exec(path)
	if (channelMatch) {
		if (!config.crawlable) return renderHtml(privatePage(), { 'x-robots-tag': 'noindex' })
		const found = publicPage(path)
		if (!found) {
			const viewer = viewerOf(req)
			if (viewer && canSee(channelMatch[1], viewer)) return renderHtml(privatePage(), { 'x-robots-tag': 'noindex' })
			return notFound(req, path)
		}
		if (wantsMarkdown(req))
			return new Response(found.markdown, {
				headers: {
					'content-type': 'text/markdown; charset=utf-8',
					'cache-control': 'no-cache',
					vary: 'Accept',
					...baseHeaders,
					...serviceDoc,
				},
			})
		return renderHtml(found, { vary: 'Accept' })
	}
	if (
		path === '/activity' ||
		path === '/settings' ||
		path === '/settings/chat-style' ||
		path === '/search' ||
		(path === '/components' && !config.prod)
	)
		return renderHtml(privatePage(), { 'x-robots-tag': 'noindex' })
	const info = infoPage(path)
	if (info) {
		const extra: Record<string, string> = {
			vary: 'Accept',
			...(!config.crawlable && { 'x-robots-tag': 'noindex' }),
		}
		if (wantsMarkdown(req))
			return new Response(info.markdown, {
				headers: {
					'content-type': 'text/markdown; charset=utf-8',
					'cache-control': 'no-cache',
					...baseHeaders,
					...serviceDoc,
					...extra,
				},
			})
		return renderStandaloneHtml(info, extra)
	}
	const full = resolve(root, `.${path}`)
	const file = Bun.file(full)
	if (full.startsWith(`${root}/`) && !path.endsWith('/') && (await file.exists())) {
		const type: Record<string, string> =
			path.endsWith('.md') || path.endsWith('.txt') ? { 'content-type': 'text/markdown; charset=utf-8' } : {}
		const cache =
			path === '/index.html'
				? 'no-store'
				: path.startsWith('/assets/')
					? 'public, max-age=31536000, immutable'
					: 'no-cache'
		const sec = path === '/index.html' ? htmlSecurityHeaders(await file.text()) : baseHeaders
		return new Response(file, { headers: { 'cache-control': cache, ...sec, ...type } })
	}
	return notFound(req, path)
}
