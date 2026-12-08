// The running version and the newest change seq, for update checks.
import { ok, route } from '../route'
import { lastSeq } from '../sync'
import { currentVersion } from '../version'

export const GET = route('public', () => ok({ version: currentVersion(), seq: lastSeq() }))
