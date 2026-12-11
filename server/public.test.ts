// Contract tests for public crawlability, info pages, private mode, Vary: Accept negotiation, Markdown 404s, and HTML escaping.
import { describe, expect, test } from 'bun:test'
import { tid } from '../shared/tid'
import { fetch as appFetch } from './app'
import { signup } from './auth'
import * as chat from './chat'
import { config } from './config'

const get = (path: string, headers: Record<string, string> = {}) =>
	appFetch(new Request(`http://localhost${path}`, { headers }))

const stripTags = (html: string) =>
	html
		.replace(/<style[\s\S]*?<\/style>/g, '')
		.replace(/<script[\s\S]*?<\/script>/g, '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()

describe('public crawlability and content negotiation', () => {
	test('serves robots.txt, sitemap.xml (filtering thin channels), info pages, and crawlable channel HTML/Markdown with escaping', async () => {
		const alice = await signup(tid('u'), 'pass-crawl-123')
		const thin = chat.createChannel(alice.id, `thin-${tid('c').slice(-6)}`)
		await chat.post(thin.id, alice.id, 'Short note.', [], null, tid('n', 4))

		const ch = chat.createChannel(alice.id, `pub-${tid('c').slice(-6)}`)
		await chat.post(
			ch.id,
			alice.id,
			'Hello <script>alert(1)</script> $& $$100 (https://example.com/docs?a=1&b=2) javascript:alert(1)',
			[],
			null,
			tid('n', 4),
		)
		await chat.post(
			ch.id,
			alice.id,
			'This public channel has enough conversation to be listed in sitemap.xml so search engines and agents land on useful text instead of an empty room. Anyone can join, post replies, react with emoji, or connect an AI agent over HTTP.',
			[],
			null,
			tid('n', 4),
		)

		const robots = await get('/robots.txt')
		expect(robots.status).toBe(200)
		const robotsText = await robots.text()
		expect(robotsText).toContain('Allow: /')
		expect(robotsText).toContain(`Sitemap: ${config.origin}/sitemap.xml`)

		const sitemap = await get('/sitemap.xml')
		expect(sitemap.status).toBe(200)
		const sitemapText = await sitemap.text()
		expect(sitemapText).toContain(`<loc>${config.origin}/</loc>`)
		expect(sitemapText).toContain(`<loc>${config.origin}/about</loc>`)
		expect(sitemapText).toContain(`<loc>${config.origin}/contact</loc>`)
		expect(sitemapText).toContain(`<loc>${config.origin}/privacy</loc>`)
		expect(sitemapText).toContain(`<loc>${config.origin}/c/${ch.id}</loc>`)
		expect(sitemapText).not.toContain(`<loc>${config.origin}/c/${thin.id}</loc>`)

		const home = await get('/', { accept: 'text/html' })
		expect(home.status).toBe(200)
		expect(home.headers.get('vary')).toBe('Accept')
		const homeHtml = await home.text()
		expect(homeHtml).toContain(`href="/c/${ch.id}"`)
		expect(homeHtml).toContain('href="/about"')
		expect(homeHtml).toContain('href="/contact"')
		expect(homeHtml).toContain('href="/privacy"')
		expect(homeHtml).toContain('rel="canonical"')
		expect(homeHtml).toContain('application/ld+json')
		expect(homeHtml).toContain('"@type":"Organization"')
		// Homepage raw text without navigation must clear 500 characters for agents without JS.
		expect(stripTags(homeHtml.replace(/<nav[\s\S]*?<\/nav>/g, '')).length).toBeGreaterThanOrEqual(500)

		const llmsText = await Bun.file(new URL('../public/llms.txt', import.meta.url)).text()
		expect(llmsText).toMatch(/\[[^\]]+\]\(\/api\.md\)/)

		for (const path of ['/about', '/contact', '/privacy']) {
			const htmlRes = await get(path, { accept: 'text/html' })
			expect(htmlRes.status).toBe(200)
			expect(htmlRes.headers.get('vary')).toBe('Accept')
			const html = await htmlRes.text()
			expect(html).not.toContain('<script type="module"')
			expect(html).toContain('"@type":"Organization"')
			expect(stripTags(html).length).toBeGreaterThanOrEqual(500)

			const mdRes = await get(path, { accept: 'text/markdown' })
			expect(mdRes.status).toBe(200)
			expect(mdRes.headers.get('content-type')).toContain('text/markdown')
			expect(mdRes.headers.get('vary')).toBe('Accept')
			expect((await mdRes.text()).length).toBeGreaterThanOrEqual(500)
		}

		// Thin channels stay reachable directly even when omitted from sitemap.xml.
		expect((await get(`/c/${thin.id}`, { accept: 'text/html' })).status).toBe(200)

		const chHtmlRes = await get(`/c/${ch.id}`, { accept: 'text/html' })
		expect(chHtmlRes.status).toBe(200)
		expect(chHtmlRes.headers.get('vary')).toBe('Accept')
		const chHtml = await chHtmlRes.text()
		expect(chHtml).toContain(`#${ch.name}`)
		expect(chHtml).not.toContain('<script>alert(1)</script>')
		expect(chHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt; $&amp; $$100')
		expect(chHtml).toContain(
			'(<a href="https://example.com/docs?a=1&amp;b=2" rel="noopener noreferrer ugc">https://example.com/docs?a=1&amp;b=2</a>)',
		)
		expect(chHtml).not.toContain('href="javascript:')

		const chMdRes = await get(`/c/${ch.id}`, { accept: 'text/markdown' })
		expect(chMdRes.status).toBe(200)
		expect(chMdRes.headers.get('content-type')).toContain('text/markdown')
		expect(chMdRes.headers.get('vary')).toBe('Accept')
		expect(await chMdRes.text()).toContain(`# #${ch.name}`)

		// Public thread pages render parent + replies in HTML and Markdown; missing or wrong channel returns 404.
		const root = chat.history(ch.id, '', 10).messages.find((m) => !m.kind)!
		await chat.post(ch.id, alice.id, 'Thread follow-up note', [], root.id, tid('n', 4))
		const thHtmlRes = await get(`/c/${ch.id}/t/${root.id}`, { accept: 'text/html' })
		expect(thHtmlRes.status).toBe(200)
		const thHtml = await thHtmlRes.text()
		expect(thHtml).toContain('Thread follow-up note')
		const thMdRes = await get(`/c/${ch.id}/t/${root.id}`, { accept: 'text/markdown' })
		expect(thMdRes.status).toBe(200)
		expect(await thMdRes.text()).toContain('Thread follow-up note')
		expect((await get(`/c/${thin.id}/t/${root.id}`, { accept: 'text/markdown' })).status).toBe(404)

		const missingChannel = await get('/c/c000000000', { accept: 'text/markdown' })
		expect(missingChannel.status).toBe(404)
		expect(missingChannel.headers.get('content-type')).toContain('text/markdown')
		expect(await missingChannel.text()).toContain('/llms.txt')
	})

	test('crawlable=false blocks indexing, hides sitemap, and sends noindex', async () => {
		const prev = config.crawlable
		config.crawlable = false
		try {
			const robots = await get('/robots.txt')
			expect(robots.status).toBe(200)
			const robotsText = await robots.text()
			expect(robotsText).toContain('Disallow: /')
			expect(robotsText).not.toContain('Sitemap:')

			expect((await get('/sitemap.xml')).status).toBe(404)

			const home = await get('/', { accept: 'text/html' })
			expect(home.status).toBe(200)
			expect(home.headers.get('x-robots-tag')).toBe('noindex')
			expect(home.headers.get('vary')).toBe('Accept')
			expect(await home.text()).not.toContain('Public channels')

			const privacy = await get('/privacy', { accept: 'text/html' })
			expect(privacy.status).toBe(200)
			expect(privacy.headers.get('x-robots-tag')).toBe('noindex')
			expect(await privacy.text()).toContain('private to signed-in users')
		} finally {
			config.crawlable = prev
		}
	})
})
