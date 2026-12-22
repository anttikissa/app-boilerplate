// Verify page-shell cache headers, static error logging, and client boot error reporting.
import { expect, test } from 'bun:test'
import { fetch } from './app'
import { out } from './log'

test('POST /api/client-log logs sanitized client reports and rejects empty kind', async () => {
	const lines: string[] = []
	const prev = out.write
	out.write = (line) => lines.push(line)
	try {
		const res = await fetch(
			new Request('http://localhost/api/client-log', {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					'user-agent': 'Mozilla/5.0 iPhone',
				},
				body: JSON.stringify({
					kind: 'asset_error',
					detail: '/assets/old.js\ninjected',
					path: '/',
					version: 'b0ed651',
					vis: 'visible',
					online: true,
				}),
			}),
		)
		expect(res.status).toBe(204)
		expect(
			lines.some((l) => l.includes('client ') && l.includes('asset_error') && l.includes('/assets/old.js injected')),
		).toBe(true)
		const bad = await fetch(
			new Request('http://localhost/api/client-log', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ kind: '' }),
			}),
		)
		expect(bad.status).toBe(422)
	} finally {
		out.write = prev
	}
})

test('missing static assets return 404 and write a static log line', async () => {
	const lines: string[] = []
	const prev = out.write
	out.write = (line) => lines.push(line)
	try {
		const res = await fetch(
			new Request('http://localhost/assets/missing-bundle.js', {
				headers: { 'user-agent': 'Mozilla/5.0 iPhone', referer: 'https://example.com/' },
			}),
		)
		expect(res.status).toBe(404)
		expect(
			lines.some(
				(l) =>
					l.includes('static ') &&
					l.includes('GET /assets/missing-bundle.js 404') &&
					l.includes('ref=https://example.com/'),
			),
		).toBe(true)
	} finally {
		out.write = prev
	}
})
