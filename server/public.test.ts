// Contract tests for public crawlability, private mode, Vary: Accept negotiation, Markdown 404s, and HTML escaping.
import { describe, expect, test } from 'bun:test'
import { tid } from '../shared/tid'
import { fetch as appFetch } from './app'
import { signup } from './auth'
import * as chat from './chat'
import { config } from './config'

const get = (path: string, headers: Record<string, string> = {}) =>
	appFetch(new Request(`http://localhost${path}`, { headers }))

describe('public crawlability and content negotiation', () => {
	test('serves robots.txt, sitemap.xml, Vary: Accept, and crawlable channel HTML/Markdown with escaping', async () => {
		const alice = await signup(tid('u'), 'pass-crawl-123')
		const ch = chat.createChannel(alice.id, `pub-${tid('c').slice(-6)}`)
		chat.post(ch.id, alice.id, 'Hello <script>alert(1)</script> $& $$100', null, tid('n', 4))

		const robots = await get('/robots.txt')
		expect(robots.status).toBe(200)
		const robotsText = await robots.text()
		expect(robotsText).toContain('Allow: /')
		expect(robotsText).toContain(`Sitemap: ${config.origin}/sitemap.xml`)

		const sitemap = await get('/sitemap.xml')
		expect(sitemap.status).toBe(200)
		const sitemapText = await sitemap.text()
		expect(sitemapText).toContain(`<loc>${config.origin}/</loc>`)
		expect(sitemapText).toContain(`<loc>${config.origin}/c/${ch.id}</loc>`)

		const home = await get('/', { accept: 'text/html' })
		expect(home.status).toBe(200)
		expect(home.headers.get('vary')).toBe('Accept')
		const homeHtml = await home.text()
		expect(homeHtml).toContain(`href="/c/${ch.id}"`)
		expect(homeHtml).toContain('rel="canonical"')
		expect(homeHtml).toContain('application/ld+json')

		const chHtmlRes = await get(`/c/${ch.id}`, { accept: 'text/html' })
		expect(chHtmlRes.status).toBe(200)
		expect(chHtmlRes.headers.get('vary')).toBe('Accept')
		const chHtml = await chHtmlRes.text()
		expect(chHtml).toContain(`#${ch.name}`)
		expect(chHtml).not.toContain('<script>alert(1)</script>')
		expect(chHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt; $&amp; $$100')

		const chMdRes = await get(`/c/${ch.id}`, { accept: 'text/markdown' })
		expect(chMdRes.status).toBe(200)
		expect(chMdRes.headers.get('content-type')).toContain('text/markdown')
		expect(chMdRes.headers.get('vary')).toBe('Accept')
		expect(await chMdRes.text()).toContain(`# #${ch.name}`)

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
		} finally {
			config.crawlable = prev
		}
	})
})
