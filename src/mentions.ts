// Hello @mentions on the web: suggest channel members while typing @ in a message box, and highlight the
// mentioned usernames in message text.
import { mentionPattern, nameOf, type User } from '../shared/chat'
import { api } from './api'
import { h } from './dom'
import { bindProfileTrigger } from './profile'

// Message text as nodes, with each mentioned @username wrapped as an interactive profile trigger; the viewer's own mention stands out.
export function mentionNodes(text: string, mentions: { id: string; username: string }[], me: string | undefined) {
	const byLower = new Map(mentions.map((u) => [u.username.toLowerCase(), u]))
	const out: (Node | string)[] = []
	let at = 0
	for (const m of text.matchAll(mentionPattern)) {
		const target = byLower.get(m[1].toLowerCase())
		if (!target) continue
		const btn = h('button', { type: 'button', class: target.id === me ? 'mention me' : 'mention' }, m[0])
		bindProfileTrigger(btn, () => ({ username: target.username }))
		out.push(text.slice(at, m.index), btn)
		at = m.index + m[0].length
	}
	out.push(text.slice(at))
	return out
}

// The @word being typed just before the caret, or null.
const typing = (input: HTMLTextAreaElement) => /(?<![\w@])@(\w{0,20})$/.exec(input.value.slice(0, input.selectionStart))

// A list of matching channel members above the message box. Arrows move, Enter or Tab picks, Escape closes.
// Call it before adding the box's own keydown listener, so a pick is not also a send.
export function mentionSuggest(input: HTMLTextAreaElement, channelId: string, me: () => string | undefined) {
	const listId = `mentions-${input.id}`
	const el = h('div', { class: 'mention-list', id: listId, role: 'listbox', hidden: true })
	input.setAttribute('aria-autocomplete', 'list')
	input.setAttribute('aria-controls', listId)
	let members: User[] = []
	let shown: User[] = []
	let active = 0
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
	const render = () => {
		const m = typing(input)
		const q = m?.[1].toLowerCase() ?? ''
		shown = !m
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
		if (!shown.length) return close()
		active = Math.min(active, shown.length - 1)
		el.replaceChildren(
			...shown.map((u, i) =>
				h(
					'div',
					{
						id: `${listId}-${i}`,
						class: 'mention-option',
						role: 'option',
						'aria-selected': i === active ? 'true' : 'false',
						onmousedown: (e: MouseEvent) => e.preventDefault(),
						onclick: () => pick(u),
					},
					h('span', { class: 'mention-name' }, nameOf(u)),
					u.displayName ? h('span', { class: 'mention-username' }, `@${u.username}`) : null,
				),
			),
		)
		el.hidden = false
		input.setAttribute('aria-activedescendant', `${listId}-${active}`)
	}
	input.addEventListener('input', async () => {
		if (!typing(input)) return close()
		if (!open) {
			open = true
			active = 0
			members = (await api<{ members: User[] }>('GET', `/api/channels/${channelId}/members`)).members
		}
		if (open) render()
	})
	input.addEventListener('blur', close)
	input.addEventListener('keydown', (e) => {
		if (el.hidden || e.isComposing) return
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			active = (active + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length
			render()
		} else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') pick(shown[active])
		else if (e.key === 'Escape') close()
		else return
		e.preventDefault()
		e.stopImmediatePropagation()
	})
	return el
}
