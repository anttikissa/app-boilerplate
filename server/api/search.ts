// Searches messages in the channels the caller may see, best match first, a page at a time.
import { fail } from '../http'
import { ok, route } from '../route'
import { search } from '../search'

export const GET = route('guest', (c) => {
	const q = c.url.searchParams.get('q')?.trim() ?? ''
	if (!q || q.length > 200) fail(422, 'invalid', 'q must be 1 to 200 characters of search text.', { field: 'q' })
	const offset = Number(c.url.searchParams.get('offset') ?? 0)
	if (!Number.isInteger(offset) || offset < 0)
		fail(422, 'invalid', 'offset must be a whole number from 0 up; use next from the previous page.', {
			field: 'offset',
		})
	return ok(search(c.auth?.user.id ?? '', q, offset))
})
