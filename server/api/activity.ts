// Shows mentions and watched replies in the reader's joined channels.
import { activity } from '../activity'
import { ok, route } from '../route'

export const GET = route('user', ({ auth, url }) =>
	ok({ items: activity(auth.user.id, url.searchParams.get('filter'), url.searchParams.has('unread')) }),
)
