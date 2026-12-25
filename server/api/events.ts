// The live event stream (server-sent events), resuming after Last-Event-ID or ?since=. EventSource cannot
// send an Accept header, so ?format=ason asks for ASON.
import { stringify } from '../../shared/ason'
import { config } from '../config'
import { encode } from '../http'
import { cursor, route } from '../route'
import { stream } from '../sync'
import { currentVersion } from '../version'

export const GET = route('user', (c) => {
	const since = cursor(c.req.headers.get('last-event-id') ?? c.url.searchParams.get('since'))
	const body = stream(
		c.auth.user.id,
		c.auth.session.id,
		c.auth.session.expiresAt,
		since,
		currentVersion(),
		(v) => (c.url.searchParams.get('format') === 'ason' ? stringify(v, 'short') : encode(c.req, v)),
		c.ended,
		c.ip,
	)
	return new Response(body, {
		headers: {
			'content-type': 'text/event-stream; charset=utf-8',
			'cache-control': 'no-cache',
			'x-accel-buffering': 'no',
			'x-content-type-options': 'nosniff',
			...(config.prod && !config.test ? { 'strict-transport-security': 'max-age=31536000' } : {}),
		},
	})
})
