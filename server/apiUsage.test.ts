// Verify that usage accounting preserves responses and counts retries without storing private data.
import { expect, test } from 'bun:test'
import { parse } from '../shared/ason'
import { apiCall } from './apiUsage'
import { db } from './db'

test('each attempt keeps its own limits, outcome and cost without credentials or content', async () => {
	const call = (request: () => Promise<Response>) => apiCall('fixture', 'send', request)
	await call(
		async () =>
			new Response('private message', {
				status: 429,
				headers: { 'retry-after': '5', 'x-ratelimit-remaining': '0', 'set-cookie': 'private cookie' },
			}),
	)
	const failure = new Error('private address')
	await expect(
		call(async () => {
			throw failure
		}),
	).rejects.toBe(failure)
	const response = await apiCall('fixture', 'send', async () => new Response('private reply'), {
		units: 3,
		unitPrice: 0.02,
		currency: 'USD',
	})
	expect(await response.text()).toBe('private reply')
	const rows = db.query("SELECT * FROM api_usage WHERE provider = 'fixture' ORDER BY id").all() as Record<
		string,
		unknown
	>[]
	expect(rows.map((row) => row.status)).toEqual([429, null, 200])
	expect(parse(String(rows[0].rate_limits))).toEqual({ 'retry-after': '5', 'x-ratelimit-remaining': '0' })
	expect(rows[1].network_error).toBe('NetworkError')
	expect(rows[2]).toMatchObject({ units: 3, unit_price: 0.02, currency: 'USD' })
	expect(JSON.stringify(rows)).not.toContain('private')
})
