// Serves the web client build, robots.txt, sitemap.xml, public HTML/Markdown fallbacks, agent guides, and 404s.
import { config } from './config'
import { privatePage, publicPage, publicUrls } from './public'

const root = config.dist
const page = Bun.file(`${root}/index.html`)
const guide = Bun.file(`${root}/llms.txt`)
const serviceDoc = { link: '</llms.txt>; rel="service-doc"' }
const fallbackTemplate =
	'<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>Hello</title><!--head--></head><body><main id="loading"><!--body--></main></body></html>'

const channelRoute = /^\/c\/[0-9a-z]+$/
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
		.replace('<!--head-->', () => meta.head)
		.replace('<!--body-->', () => meta.body)
	return new Response(html, {
		headers: {
			'content-type': 'text/html; charset=utf-8',
			'cache-control': 'no-cache',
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
			headers: { 'content-type': 'text/markdown; charset=utf-8', vary: 'Accept', ...serviceDoc },
		})
	}
	return new Response('Not found\n', {
		status: 404,
		headers: { 'content-type': 'text/plain; charset=utf-8', vary: 'Accept', ...serviceDoc },
	})
}

const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function robotsTxt() {
	const body = config.crawlable
		? `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${config.origin}/sitemap.xml\n`
		: 'User-agent: *\nDisallow: /\nAllow: /llms.txt\nAllow: /api.md\n'
	return new Response(body, {
		headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-cache' },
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
		headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'no-cache' },
	})
}

export async function serveStatic(req: Request, path: string) {
	if (path === '/robots.txt') return robotsTxt()
	if (path === '/sitemap.xml') return config.crawlable ? sitemapXml() : notFound(req, path)
	if (path === '/') {
		if (wantsMarkdown(req) && (await guide.exists()))
			return new Response(guide, {
				headers: {
					'content-type': 'text/markdown; charset=utf-8',
					'cache-control': 'no-cache',
					vary: 'Accept',
					...serviceDoc,
				},
			})
		if (!config.crawlable) return renderHtml(privatePage(), { vary: 'Accept', 'x-robots-tag': 'noindex' })
		return renderHtml(publicPage('/')!, { vary: 'Accept' })
	}
	if (channelRoute.test(path)) {
		if (!config.crawlable) return renderHtml(privatePage(), { 'x-robots-tag': 'noindex' })
		const found = publicPage(path)
		if (!found) return notFound(req, path)
		if (wantsMarkdown(req))
			return new Response(found.markdown, {
				headers: {
					'content-type': 'text/markdown; charset=utf-8',
					'cache-control': 'no-cache',
					vary: 'Accept',
					...serviceDoc,
				},
			})
		return renderHtml(found, { vary: 'Accept' })
	}
	if (path === '/settings') return renderHtml(privatePage(), { 'x-robots-tag': 'noindex' })
	const file = Bun.file(root + path)
	if (!path.includes('..') && !path.endsWith('/') && (await file.exists())) {
		const type: Record<string, string> =
			path.endsWith('.md') || path.endsWith('.txt') ? { 'content-type': 'text/markdown; charset=utf-8' } : {}
		const cache = path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
		return new Response(file, { headers: { 'cache-control': cache, ...type } })
	}
	return notFound(req, path)
}
