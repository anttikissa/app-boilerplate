// The running version and the newest change seq, for update checks, and whether guests and sign-up are open.
import { config } from '../config'
import { ok, route } from '../route'
import { lastSeq } from '../sync'
import { currentVersion } from '../version'

export const GET = route('public', () =>
	ok({ version: currentVersion(), seq: lastSeq(), crawlable: config.crawlable, signup: config.signup }),
)
