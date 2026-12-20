// Account for each external request without recording addresses, credentials or message contents.
import { stringify } from '../shared/ason'
import { db } from './db'

type Charge = { units: number; unitPrice: number; currency: string }

export async function apiCall<T extends { status: number; headers: Headers }>(
	provider: string,
	operation: string,
	request: () => Promise<T>,
	charge?: Charge,
): Promise<T> {
	const { lastInsertRowid: id } = db
		.query('INSERT INTO api_usage (started_at, provider, operation) VALUES (?, ?, ?)')
		.run(Date.now(), provider, operation)
	let response: T
	try {
		response = await request()
	} catch (error) {
		const kind = error instanceof DOMException && error.name === 'TimeoutError' ? 'TimeoutError' : 'NetworkError'
		db.query('UPDATE api_usage SET network_error = ? WHERE id = ?').run(kind, id)
		throw error
	}
	const limits: Record<string, string> = {}
	for (const [name, value] of response.headers) {
		if (/^(retry-after|(?:x-)?rate-?limit(?:-(?:limit|remaining|reset|policy)(?:-requests|-tokens)?)?)$/.test(name))
			limits[name] = value
	}
	db.query(
		'UPDATE api_usage SET status = ?, rate_limits = ?, units = ?, unit_price = ?, currency = ? WHERE id = ?',
	).run(
		response.status,
		Object.keys(limits).length ? stringify(limits, 'short') : null,
		charge?.units ?? null,
		charge?.unitPrice ?? null,
		charge?.currency ?? null,
		id,
	)
	return response
}
