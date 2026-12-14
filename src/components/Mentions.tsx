// Hello @mentions and inline links on the web: suggest channel members while typing @ in a message box, and
// turn matched @usernames and HTTP(S) URLs in message text into interactive elements.
import './Mentions.css'
import type { User } from '../../shared/chat'
import { messageParts, nameOf } from '../../shared/chat'
import { api } from '../api'
import { createEffect } from 'solid-js'
import { bindInlineEmojiPreview } from './EmojiPreview'
import { bindProfileTrigger } from '../lib/profile'
import { state } from '../state'

// Message text as nodes, with HTTP(S) links as external anchors, known :custom_emoji: as inline images, and
// each mentioned @username wrapped as an interactive profile trigger; the viewer's own mention stands out.
export function messageNodes(
	text: string,
	mentions: { id: string; username: string }[],
	me: string | undefined,
	customEmoji: Record<string, string> = {},
) {
	return messageParts(text, mentions, customEmoji).map((part) => {
		if (part.type === 'text') return part.text
		if (part.type === 'link') {
			return (
				<a class="msg-link" href={part.href} target="_blank" rel="noopener noreferrer">
					{part.text}
				</a>
			) as HTMLAnchorElement
		}
		if (part.type === 'emoji') {
			const wrap = (
				<span class="inline-emoji" role="button" tabindex={0} aria-label={part.text}>
					<img class="custom-emoji" src={`/files/${part.emoji.file}`} alt={part.text} loading="lazy" decoding="async" />
				</span>
			) as HTMLSpanElement
			bindInlineEmojiPreview(wrap, part.emoji.name)
			return wrap
		}
		const btn = (
			<button type="button" class={part.user.id === me ? 'mention me' : 'mention'}>
				{part.text}
			</button>
		) as HTMLButtonElement
		bindProfileTrigger(btn, () => ({ username: part.user.username }))
		return btn
	})
}

// The @word being typed just before the caret, or null.
const typing = (input: HTMLTextAreaElement) =>
	/(?<![\p{L}\p{M}\p{N}_@])@([\p{L}\p{M}\p{N}_.-]{0,21})$/u.exec(input.value.slice(0, input.selectionStart))

// A list of matching channel members above the message box. Arrows move, Enter or Tab picks, Escape closes.
// Call it before adding the box's own keydown listener, so a pick is not also a send.
export function mentionSuggest(input: HTMLTextAreaElement, channelId: string, me: () => string | undefined) {
	const listId = `mentions-${input.id}`
	const el = (<div class="Mentions mention-list" id={listId} role="listbox" hidden={true} />) as HTMLDivElement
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
			...shown.map(
				(u, i) =>
					(
						<div
							id={`${listId}-${i}`}
							class="mention-option"
							role="option"
							aria-selected={i === active ? 'true' : 'false'}
							onMouseDown={(e: MouseEvent) => e.preventDefault()}
							onClick={() => pick(u)}
						>
							<span class="mention-name">{nameOf(u)}</span>
							{u.displayName ? <span class="mention-username">{`@${u.username}`}</span> : null}
						</div>
					) as HTMLDivElement,
			),
		)
		el.hidden = false
		input.setAttribute('aria-activedescendant', `${listId}-${active}`)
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
		if (!open) {
			open = true
			active = 0
			await load()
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
