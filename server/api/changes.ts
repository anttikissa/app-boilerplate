// Catch-up: the visible changes after a cursor, a page at a time.
import { cursor, ok, route } from '../route'
import { changes } from '../sync'

export const GET = route('user', (c) => ok(changes(cursor(c.url.searchParams.get('since')) ?? 0, c.auth.user.id)))
