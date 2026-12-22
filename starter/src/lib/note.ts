// Live merge: send each edit as it happens, one at a time, and merge remote edits into the field.
// Keep unsent text on this device until the server confirms it.
import { createSignal } from 'solid-js'
import { api, ApiError } from '../api'
import { parse, stringify } from '../../shared/ason'
import { tid } from '../../shared/tid'
import { apply, diff, rebase, transform, type Edit } from '../../shared/edit'
import type { Note } from '../../shared/note'

declare const BUILD_VERSION: string
type Pending = Edit & { edit: string }
type Entry = Pending & { seq: number; edited: number }
export function editor(user: string, field: HTMLTextAreaElement) {
	const key = 'draft:' + user
	const [status, setStatus] = createSignal('Connecting…')
	const [conflict, setConflict] = createSignal<{ mine: string; saved: Note } | null>(null)
	const [updated, setUpdated] = createSignal(false)
	const [online, setOnline] = createSignal(false)
	const [failed, setFailed] = createSignal(false)
	const draft = parse(localStorage.getItem(key) ?? 'undefined') as
		| { text: string; base?: Note; pending?: Pending[] }
		| undefined
	const pending = draft?.pending ?? []
	let base: Note | undefined
	let text = ''
	let clashing = false
	let closed = false
	let stream: EventSource | undefined
	function display(text: string) {
		if (field.value === text) return
		const { selectionStart: a, selectionEnd: b, selectionDirection: direction, scrollTop } = field
		field.value = text
		field.setSelectionRange(a, b, direction)
		field.scrollTop = scrollTop
	}
	function show() {
		if (!base) return
		text = field.value
		setConflict(clashing ? { mine: text, saved: base } : null)
		if (clashing) localStorage.setItem(key, stringify({ text }))
		else if (pending.length) localStorage.setItem(key, stringify({ base, pending, text }))
		else localStorage.removeItem(key)
		setStatus(
			clashing
				? ''
				: pending.length
					? 'Saving…'
					: base.seq
						? 'Saved at ' + new Date(base.edited).toLocaleTimeString()
						: 'No edits yet.',
		)
	}
	function clash() {
		pending.length = 0
		clashing = field.value !== base!.text
		setFailed(false)
		show()
	}
	function enqueue(e: Edit) {
		pending.push({ ...e, edit: tid('e') })
		show()
		if (pending.length === 1) void send()
	}
	async function send() {
		const head = pending[0]
		if (!head) return
		const connection = stream
		try {
			await api('PATCH', '/api/note', { seq: base!.seq, ...head })
		} catch (error) {
			if (closed || head !== pending[0] || connection !== stream) return
			if (error instanceof ApiError && (error.status === 409 || error.status === 422)) return clash()
			setFailed(true)
			reconnect()
		}
	}
	function receive(e: Entry | Note) {
		if (!base || e.seq <= base.seq) return
		if ('text' in e) {
			base = e
			if (pending.length || clashing) return clash()
			display(e.text)
		} else {
			base = { text: apply(base.text, e), seq: e.seq, edited: e.edited, edit: e.edit }
			if (clashing) return show()
			if (pending[0]?.edit === e.edit) {
				pending.shift()
				setFailed(false)
				show()
				return void send()
			}
			const r = rebase(pending, e)
			if (!r) return clash()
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
				base = draft?.base ?? (await api<Note>('GET', '/api/note'))
				if (closed) return
				field.disabled = false
				display(draft?.text ?? base.text)
				clashing = !pending.length && field.value !== base.text
				show()
			} catch {
				setStatus('Could not load the note.')
				setFailed(true)
				return reconnect()
			}
		}
		if (closed) return
		const events = (stream = new EventSource(`/api/events?since=${base!.seq}&format=ason`))
		events.addEventListener('hello', (e) => {
			setOnline(true)
			setFailed(false)
			if (!import.meta.env.DEV && (parse(e.data) as { version: string }).version !== BUILD_VERSION) setUpdated(true)
			void send()
		})
		events.onmessage = (e) => receive(parse(e.data) as Entry | Note)
		events.onerror = () => {
			setOnline(false)
			if (events.readyState === EventSource.CLOSED) reconnect()
		}
	}
	field.oninput = () => {
		if (!base || field.value === text) return
		if (clashing) return show()
		enqueue(diff(text, field.value, field.selectionStart))
	}
	const onPageHide = () => {
		stream?.close()
		stream = undefined
	}
	const onPageShow = (e: PageTransitionEvent) => {
		if (e.persisted && !closed) void connect()
	}
	window.addEventListener('pagehide', onPageHide)
	window.addEventListener('pageshow', onPageShow)
	return {
		status: () => (failed() && pending.length ? 'Your changes are on this device only.' : status()),
		conflict,
		online,
		updated,
		failed,
		connect,
		choose(text?: string) {
			if (!base) return
			clashing = false
			display(text ?? base.text)
			if (text !== undefined) enqueue({ at: 0, del: base.text.length, ins: text })
			else show()
		},
		stop() {
			closed = true
			window.removeEventListener('pagehide', onPageHide)
			window.removeEventListener('pageshow', onPageShow)
			stream?.close()
			clearTimeout(retry)
		},
	}
}
