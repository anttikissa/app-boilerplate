// Live merge: send each edit as it happens, one at a time, and merge remote edits into the field.
// Keep unsent text on this device until the server confirms it.
import { createSignal } from 'solid-js'
import { api, ApiError } from '../api'
import { parse, stringify } from '../../shared/ason'
import { tid } from '../../shared/tid'
import { apply, diff, transform, type Edit } from '../../shared/edit'
import type { Note } from '../../shared/note'

declare const BUILD_VERSION: string
type Entry = Edit & { seq: number; edit: string; edited: number }
export function editor(user: string, field: HTMLTextAreaElement) {
	const key = 'draft:' + user
	const [status, setStatus] = createSignal('Connecting…')
	const [conflict, setConflict] = createSignal<{ mine: string; saved: Note } | null>(null)
	const [updated, setUpdated] = createSignal(false)
	const [online, setOnline] = createSignal(false)
	const [failed, setFailed] = createSignal(false)
	const draft = parse(localStorage.getItem(key) ?? 'undefined') as { seq: number; text: string } | undefined
	let base: Note | undefined // the server text at version base.seq
	let inflight: (Edit & { id: string }) | undefined // sent, not yet confirmed
	let buffer: Edit | undefined // typed since, relative to base plus inflight
	let sending = false,
		lost = false, // failed(), readable at once after a write
		closed = false,
		stream: EventSource | undefined
	function display(text: string) {
		if (field.value === text) return
		const { selectionStart: a, selectionEnd: b, selectionDirection: direction, scrollTop } = field
		field.value = text
		field.setSelectionRange(a, b, direction)
		field.scrollTop = scrollTop
	}
	function show() {
		if (!base) return
		const c = conflict()
		if (c || inflight || buffer) localStorage.setItem(key, stringify({ seq: c ? -1 : base.seq, text: field.value }))
		else localStorage.removeItem(key)
		if (lost) return
		setStatus(
			c
				? ''
				: inflight || buffer
					? 'Saving…'
					: base.seq
						? 'Saved at ' + new Date(base.edited).toLocaleTimeString()
						: 'No edits yet.',
		)
	}
	function clash(saved: Note) {
		base = saved
		inflight = buffer = undefined
		if (field.value !== saved.text) setConflict({ mine: field.value, saved })
	}
	function load(note: Note) {
		base = note
		field.disabled = false
		display(draft?.text ?? note.text)
		if (draft && draft.text !== note.text) {
			if (draft.seq === note.seq) buffer = diff(note.text, draft.text)
			else setConflict({ mine: draft.text, saved: note })
		}
		show()
	}
	function send() {
		if (inflight || !buffer || conflict()) return
		inflight = { ...buffer, id: tid('e') }
		buffer = undefined
		void post()
	}
	async function post() {
		if (!inflight || sending) return
		sending = true
		const { id, ...e } = inflight
		try {
			await api('PATCH', '/api/note', { seq: base!.seq, ...e, edit: id })
		} catch (error) {
			if (error instanceof ApiError && error.status === 409) {
				clash(await api<Note>('GET', '/api/note').catch(() => base!))
			} else {
				setStatus('Your changes are on this device only.')
				setFailed((lost = true))
			}
		} finally {
			sending = false
		}
		show()
	}
	function receive(e: Entry | Note) {
		if (!base || e.seq <= base.seq) return
		if ('text' in e) {
			if (inflight || buffer) clash(e)
			else if (conflict()) setConflict({ mine: field.value, saved: (base = e) })
			else display((base = e).text)
			return show()
		}
		base = { text: apply(base.text, e), seq: e.seq, edited: e.edited, edit: e.edit }
		if (conflict()) setConflict({ mine: field.value, saved: base })
		else if (inflight?.id === e.edit) {
			inflight = undefined
			send()
		} else {
			// The server applied the remote edit first, so it goes first on ties.
			let r: Edit = e
			if (inflight) [r, inflight] = [transform(r, inflight, true), { ...transform(inflight, r), id: inflight.id }]
			if (buffer) [r, buffer] = [transform(r, buffer, true), transform(buffer, r)]
			const { selectionStart: a, selectionEnd: b, selectionDirection: direction, scrollTop } = field
			const move = (at: number) => transform({ at, del: 0, ins: '' }, r).at
			field.value = apply(field.value, r)
			field.setSelectionRange(move(a), move(b), direction)
			field.scrollTop = scrollTop
		}
		show()
	}
	let retry: ReturnType<typeof setTimeout> | undefined
	function reconnect() {
		clearTimeout(retry)
		if (!closed) retry = setTimeout(connect, 2000)
	}
	async function connect() {
		stream?.close()
		if (!base) {
			try {
				load(await api<Note>('GET', '/api/note'))
			} catch {
				setStatus('Could not load the note.')
				setFailed((lost = true))
				return reconnect()
			}
		}
		if (closed) return
		const events = (stream = new EventSource(`/api/events?since=${base!.seq}&format=ason`))
		events.addEventListener('hello', (e) => {
			setOnline(true)
			setFailed((lost = false))
			if (!import.meta.env.DEV && (parse(e.data) as { version: string }).version !== BUILD_VERSION) setUpdated(true)
			if (inflight) void post()
			else send()
			show()
		})
		events.onmessage = (e) => receive(parse(e.data) as Entry | Note)
		events.onerror = () => {
			setOnline(false)
			if (events.readyState === EventSource.CLOSED) reconnect()
		}
	}
	function change() {
		if (!base) return
		const c = conflict()
		if (c) setConflict({ ...c, mine: field.value })
		else {
			const e = diff(inflight ? apply(base.text, inflight) : base.text, field.value)
			buffer = e.del || e.ins ? e : undefined
			send()
		}
		show()
	}
	field.oninput = change
	return {
		status,
		conflict,
		online,
		updated,
		failed,
		connect,
		choose(text?: string) {
			if (!base) return
			setConflict(null)
			display(text ?? base.text)
			if (text !== undefined) buffer = { at: 0, del: base.text.length, ins: text }
			send()
			show()
		},
		stop() {
			closed = true
			stream?.close()
			clearTimeout(retry)
		},
	}
}
