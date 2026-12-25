// Send changes over resumable streams and close revoked sessions.
import { changes, lastSeq } from './changes'
export * from './changes'
import { badge } from './activity'
import { tooMany } from './route'

type Stream = {
	user: string
	session: string
	ip: string
	cursor: number
	expiresAt: number | null
	encode(v: unknown): string
	send(text: string): boolean
	close(): void
}
const streams = new Set<Stream>()
const streamsByIp = new Map<string, number>()
export const maxStreamsPerIp = 20

export const openStreams = () => streams.size

export function wake() {
	for (const s of [...streams]) pump(s)
}

function pump(s: Stream) {
	if (!streams.has(s)) return
	if (s.expiresAt && s.expiresAt <= Date.now()) return s.close()
	let changed = false
	for (;;) {
		const page = changes(s.cursor, s.user)
		for (const c of page.changes) if (!s.send(`id: ${c.seq}\ndata: ${s.encode(c)}\n\n`)) return
		s.cursor = page.seq
		if (page.changes.length) changed = true
		if (!page.more) break
	}
	if (changed) s.send(`event: badge\ndata: ${badge(s.user)}\n\n`)
}

// An event stream: first a hello with the server version and the newest seq, then every visible change
// after `since` (or after now), each with its seq as the event id. It ends when its session expires or is
// revoked, or when the client leaves; then it calls `ended`.
export function stream(
	user: string,
	session: string,
	expiresAt: number | null,
	since: number | null,
	version: string,
	encode: (v: unknown) => string,
	ended: () => void,
	ip = '',
) {
	if (ip && (streamsByIp.get(ip) ?? 0) >= maxStreamsPerIp)
		throw tooMany(10, 'Too many open event streams from this address.')
	let s: Stream
	let closed = false
	let timer: ReturnType<typeof setTimeout> | undefined
	if (ip) streamsByIp.set(ip, (streamsByIp.get(ip) ?? 0) + 1)
	const stop = (controller?: ReadableStreamDefaultController<string>) => {
		if (closed) return
		closed = true
		if (timer) clearTimeout(timer)
		streams.delete(s)
		if (ip) {
			const left = (streamsByIp.get(ip) ?? 1) - 1
			if (left <= 0) streamsByIp.delete(ip)
			else streamsByIp.set(ip, left)
		}
		if (controller) {
			try {
				controller.close()
			} catch {}
		}
		ended()
	}
	return new ReadableStream<string>({
		start(controller) {
			s = {
				user,
				session,
				ip,
				cursor: since ?? lastSeq(),
				expiresAt,
				encode,
				send: (text) => {
					if (closed) return false
					try {
						controller.enqueue(text)
						return true
					} catch {
						stop()
						return false
					}
				},
				close: () => stop(controller),
			}
			streams.add(s)
			if (!s.send(`retry: 2000\nevent: hello\ndata: ${encode({ version, seq: lastSeq(), badge: badge(user) })}\n\n`))
				return
			pump(s)
			if (expiresAt && !closed) {
				timer = setTimeout(() => s.close(), Math.max(0, expiresAt - Date.now()))
				timer.unref?.()
			}
		},
		cancel() {
			stop()
		},
	})
}

// Ends the streams of some sessions, after they are revoked.
export function closeSessions(ids: string[]) {
	for (const s of [...streams]) if (ids.includes(s.session)) s.close()
}

export function closeAll() {
	for (const s of [...streams]) s.close()
}

// Proxies drop a silent connection; a comment line every 20 s keeps it open.
setInterval(() => {
	for (const s of [...streams]) s.send(': ping\n\n')
}, 20_000).unref()
