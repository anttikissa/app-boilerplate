// Hello @mentions on the web: suggest channel members while typing @ in a message box.
import './Mentions.css'
import type { User } from '../../shared/chat'
import { nameOf } from '../../shared/chat'
import { api } from '../api'
import { For, Show, createEffect, createSignal } from 'solid-js'
import { state } from '../state'

// The @word being typed just before the caret, or null.
const typing = (input: HTMLTextAreaElement) =>
	/(?<![\p{L}\p{M}\p{N}_@])@([\p{L}\p{M}\p{N}_.-]{0,21})$/u.exec(input.value.slice(0, input.selectionStart))

// A list of matching channel members above the message box. Arrows move, Enter or Tab picks, Escape closes.
// Call it before adding the box's own keydown listener, so a pick is not also a send.
export function mentionSuggest(input: HTMLTextAreaElement, channelId: string, me: () => string | undefined) {
	const listId = `mentions-${input.id}`
	let members: User[] = []
	const [shown, setShown] = createSignal<User[]>([])
	const [active, setActive] = createSignal(0)
	let open = false

	const close = () => {
		open = false
		el.hidden = true
		input.removeAttribute('aria-activedescendant')
	}
	const pick = (u: User) => {
		const m = typing(input)!
		const end = input.selectionStart
		input.setRangeText(`@${u.username} `, end - m[0].length, end, 'end')
		close()
		input.focus({ preventScroll: true })
	}
	const el = (
		<div class="Mentions mention-list" id={listId} role="listbox" hidden={true}>
			<For each={shown()} keyed={(u) => u.id}>
				{(u, i) => (
					<div
						id={`${listId}-${i()}`}
						class="mention-option"
						role="option"
						aria-selected={i() === active() ? 'true' : 'false'}
						onMouseDown={(e: MouseEvent) => e.preventDefault()}
						onClick={() => pick(u())}
					>
						<span class="mention-name">{nameOf(u())}</span>
						<Show when={u().displayName}>
							<span class="mention-username">{`@${u().username}`}</span>
						</Show>
					</div>
				)}
			</For>
		</div>
	) as HTMLDivElement
	input.setAttribute('aria-autocomplete', 'list')
	input.setAttribute('aria-controls', listId)
	// Signal reads lag until the next flush, so the highlighted row comes in as an argument.
	const render = (at = active()) => {
		const m = typing(input)
		const q = m?.[1].toLowerCase() ?? ''
		const list = !m
			? []
			: members
					.filter(
						(u) =>
							u.id !== me() &&
							(u.username.toLowerCase().startsWith(q) ||
								(u.displayName ?? '')
									.toLowerCase()
									.split(/\s+/)
									.some((w) => w.startsWith(q))),
					)
					.slice(0, 8)
		if (!list.length) return close()
		at = Math.min(at, list.length - 1)
		setShown(list)
		setActive(at)
		el.hidden = false
		input.setAttribute('aria-activedescendant', `${listId}-${at}`)
	}
	// Only the latest request may set the members.
	let request = 0
	async function load() {
		const n = ++request
		const got = (await api<{ members: User[] }>('GET', `/api/channels/${channelId}/members`)).members
		if (n === request) members = got
	}
	// A rename changes members' names, so an open list asks again.
	createEffect(
		() => state.renames,
		(value) =>
			void (async (r) => {
				if (!r || !open) return
				await load()
				if (open) render()
			})(value),
	)
	input.addEventListener('input', async () => {
		if (!typing(input)) return close()
		const fresh = !open
		if (fresh) {
			open = true
			await load()
		}
		if (open) render(fresh ? 0 : active())
	})
	input.addEventListener('blur', close)
	input.addEventListener('keydown', (e) => {
		if (el.hidden || e.isComposing) return
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			render((active() + (e.key === 'ArrowDown' ? 1 : shown().length - 1)) % shown().length)
		} else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') pick(shown()[active()])
		else if (e.key === 'Escape') close()
		else return
		e.preventDefault()
		e.stopImmediatePropagation()
	})
	return el
}
