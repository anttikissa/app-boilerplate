// The server's public VAPID key, for browser push subscriptions.
import * as push from '../../push'
import { ok, route } from '../../route'

export const GET = route('public', async () => ok({ publicKey: await push.publicKey() }))
