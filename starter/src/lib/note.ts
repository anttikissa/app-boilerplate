// One pending write at a time. Keep unsaved input local until the server confirms its revision.
import { createSignal } from 'solid-js'
import { api, ApiError } from '../api'
import { parse, stringify } from '../../shared/ason'
import { tid } from '../../shared/tid'
import type { Note } from '../../shared/note'

declare const BUILD_VERSION: string
type Draft = Pick<Note, 'seq' | 'text' | 'edit'>
export function editor(user: string, field: HTMLTextAreaElement) {
	const key = 'draft:' + user
	const [status, setStatus] = createSignal('Connecting…')
	const [conflict, setConflict] = createSignal<{ mine: string; saved: Note } | null>(null)
	const [updated, setUpdated] = createSignal(false)
	const [online, setOnline] = createSignal(false)
	const [failed, setFailed] = createSignal(false)
	let current: Note | undefined
	let draft: Draft | undefined = parse(localStorage.getItem(key) ?? 'undefined') as Draft | undefined
	let saving = false,
		compositionSeq: number | undefined,
		closed = false,
		stream: EventSource | undefined
	let timer: ReturnType<typeof setTimeout> | undefined,
		lastWrite = 0
	function put(d: Draft | undefined) {
		draft = d
		if (d) localStorage.setItem(key, stringify(d))
		else localStorage.removeItem(key)
	}
	function display(text: string) {
		if (field.value === text) return
		const { selectionStart: a, selectionEnd: b, selectionDirection: direction, scrollTop } = field
		field.value = text
		field.setSelectionRange(a, b, direction)
		field.scrollTop = scrollTop
	}
	function render() {
		if (!current || closed || compositionSeq !== undefined) return
		field.disabled = false
		if (!saving && draft && draft.text === current.text) put(undefined)
		const stale = draft && draft.seq !== current.seq
		setConflict(stale ? { mine: draft!.text, saved: current } : null)
		display(draft?.text ?? current.text)
		if (draft) {
			setStatus(stale ? '' : 'Saving…')
			if (!stale && !saving) schedule()
			return
		}
		setFailed(false)
		setStatus(current.seq ? 'Saved at ' + new Date(current.edited).toLocaleTimeString() : 'No edits yet.')
	}
	function receive(value: Note) {
		if (!current || value.seq > current.seq) current = value
		if (!saving) render()
	}
	function schedule() {
		timer ??= setTimeout(save, Math.max(180, lastWrite + 1100 - Date.now()))
	}
	async function save() {
		timer = undefined
		if (!draft || saving || closed || compositionSeq !== undefined || draft.seq !== current?.seq) return
		const sent = draft
		saving = true
		lastWrite = Date.now()
		setFailed(false)
		try {
			const result = await api<Note>('PUT', '/api/note', sent)
			if (closed) return
			if (draft === sent) put(undefined)
			else if (draft) put({ ...draft, seq: result.seq })
			receive(result)
		} catch (e) {
			if (e instanceof ApiError && e.status === 409) {
				await refresh()
			} else {
				setStatus('Your changes are on this device only.')
				setFailed(true)
				return
			}
		} finally {
			saving = false
		}
		render()
	}
	async function refresh() {
		try {
			receive(await api<Note>('GET', '/api/note'))
			return true
		} catch {
			setStatus('Could not load the note.')
			setFailed(true)
			return false
		}
	}
	let retry: ReturnType<typeof setTimeout> | undefined
	function reconnect() {
		clearTimeout(retry)
		if (!closed) retry = setTimeout(connect, 2000)
	}
	async function connect() {
		stream?.close()
		setFailed(false)
		if (!(await refresh())) return reconnect()
		if (closed) return
		const events = (stream = new EventSource('/api/events?since=' + current!.seq))
		events.addEventListener('hello', (e) => {
			setOnline(true)
			if (!import.meta.env.DEV && JSON.parse(e.data).version !== BUILD_VERSION) setUpdated(true)
			render()
		})
		events.onmessage = (e) => receive(JSON.parse(e.data))
		events.onerror = () => {
			setOnline(false)
			if (events.readyState === EventSource.CLOSED) reconnect()
		}
	}
	function change() {
		if (!current) return
		put({ seq: draft?.seq ?? compositionSeq ?? current.seq, text: field.value, edit: tid('e') })
		compositionSeq = undefined
		setFailed(false)
		render()
	}
	field.addEventListener('compositionstart', () => {
		compositionSeq = current?.seq
	})
	field.addEventListener('compositionend', () => {
		change()
	})
	field.oninput = () => {
		if (compositionSeq === undefined) change()
	}
	if (draft) display(draft.text)
	return {
		status,
		conflict,
		online,
		updated,
		failed,
		connect,
		choose(text?: string) {
			if (!current) return
			put(text !== undefined && draft ? { ...draft, text, seq: current.seq, edit: tid('e') } : undefined)
			render()
		},
		stop() {
			closed = true
			stream?.close()
			clearTimeout(timer)
			clearTimeout(retry)
		},
	}
}
