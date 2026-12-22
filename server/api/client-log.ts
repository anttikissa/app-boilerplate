// Receive lightweight browser boot and runtime error reports for server diagnostics (no private content).
import { authenticate } from '../auth'
import { body, pub } from '../http'
import { log } from '../log'
import { limited, route } from '../route'
import { v } from '../validate'

const ClientLog = body({
	kind: pub(v.string('Add a kind.').min(1).max(40)),
	detail: pub(v.string().max(400).optional()),
	path: pub(v.string().max(200).optional()),
	version: pub(v.string().max(40).optional()),
	vis: pub(v.string().max(20).optional()),
	online: pub(v.boolean().optional()),
})

const clean = (s?: string) => (s ? s.replace(/[\r\n\t]+/g, ' ').trim() : '')

export const POST = route('public', ClientLog, (c) => {
	limited(`client-log:${c.ip}`, 20, 60_000, 'Too many client error reports.')
	let uid = ''
	try {
		uid = authenticate(c.req)?.user.id ?? ''
	} catch {
		// Unauthenticated or expired cookie; still log the diagnostic.
	}
	const kind = clean(c.body.kind)
	const version = clean(c.body.version)
	const path = clean(c.body.path)
	const vis = clean(c.body.vis)
	const detail = clean(c.body.detail)
	const ua = clean((c.req.headers.get('user-agent') ?? '').slice(0, 120))
	const parts = [
		'client',
		c.ip,
		uid,
		kind,
		version && `v=${version}`,
		path,
		vis,
		c.body.online === false && 'offline',
		detail,
		ua && `[${ua}]`,
	].filter(Boolean)
	log(parts.join(' '))
	return { status: 204 }
})
