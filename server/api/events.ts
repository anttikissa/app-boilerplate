// The live event stream (server-sent events), resuming after Last-Event-ID or ?since=.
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
		(v) => encode(c.req, v),
		c.ended,
	)
	return new Response(body, {
		headers: {
			'content-type': 'text/event-stream; charset=utf-8',
			'cache-control': 'no-cache',
			'x-accel-buffering': 'no',
		},
	})
})
