// Send changes over resumable streams and close revoked sessions.
import { changes, lastSeq } from './changes'
export * from './changes'
import { badge } from './activity'

type Stream = {
	user: string
	session: string
	cursor: number
	expiresAt: number | null
	encode(v: unknown): string
	send(text: string): void
	close(): void
}
const streams = new Set<Stream>()

export const openStreams = () => streams.size

export function wake() {
	for (const s of streams) pump(s)
}

function pump(s: Stream) {
	if (s.expiresAt && s.expiresAt <= Date.now()) return s.close()
	let changed = false
	for (;;) {
		const page = changes(s.cursor, s.user)
		for (const c of page.changes) s.send(`id: ${c.seq}\ndata: ${s.encode(c)}\n\n`)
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
) {
	let s: Stream
	return new ReadableStream<string>({
		start(controller) {
			s = {
				user,
				session,
				cursor: since ?? lastSeq(),
				expiresAt,
				encode,
				send: (text) => controller.enqueue(text),
				close: () => {
					streams.delete(s)
					controller.close()
					ended()
				},
			}
			controller.enqueue(
				`retry: 2000\nevent: hello\ndata: ${encode({ version, seq: lastSeq(), badge: badge(user) })}\n\n`,
			)
			streams.add(s)
			pump(s)
			if (expiresAt) setTimeout(() => streams.has(s) && s.close(), Math.max(0, expiresAt - Date.now()))
		},
		cancel() {
			streams.delete(s)
			ended()
		},
	})
}

// Ends the streams of some sessions, after they are revoked.
export function closeSessions(ids: string[]) {
	for (const s of streams) if (ids.includes(s.session)) s.close()
}

export function closeAll() {
	for (const s of streams) s.close()
}

// Proxies drop a silent connection; a comment line every 20 s keeps it open.
setInterval(() => {
	for (const s of streams) s.send(': ping\n\n')
}, 20_000).unref()
