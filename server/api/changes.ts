// Catch-up: the visible changes after a cursor, a page at a time.
import { cursor, ok, route } from '../route'
import { changes } from '../sync'
import { badge } from '../activity'

export const GET = route('user', (c) =>
	ok({ ...changes(cursor(c.url.searchParams.get('since')) ?? 0, c.auth.user.id), badge: badge(c.auth.user.id) }),
)
