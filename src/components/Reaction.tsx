// Show who reacted and let the reader toggle a reaction.
import './Reaction.css'
import type { Message } from '../../shared/chat'
import { openAuthModal } from '../routes/Auth'

import { customEmojiNameOf } from '../../shared/rules'
import { deep, snapshot } from 'solid-js'
import { copy } from '../copy'
import { toast } from './Toast'
import { rememberEmoji } from '../emoji'
import { bindReactionPreview } from './EmojiPreview'
import { state, readOnly, toggleReaction } from '../state'
export function toggleMessageReaction(m: Message, emoji: string) {
	if (!state.me) return openAuthModal(true, copy.guestReactReason(state.channels[m.channelId]?.name ?? ''))
	if (!m.reactions.some((r) => r.emoji === emoji && r.mine)) rememberEmoji(emoji)
	toggleReaction(m, emoji).catch((x) => toast(x.message))
}

export function Reaction(props: { messageId: string; emoji: string }) {
	const message = () => state.messages[props.messageId]
	const reaction = () => message()?.reactions.find((r) => r.emoji === props.emoji)
	const customName = customEmojiNameOf(props.emoji)
	const file = () => (customName && Object.hasOwn(state.customEmoji, customName) ? state.customEmoji[customName] : null)
	const interactive = () => {
		const cid = message()?.channelId
		return !state.me || !!(cid && state.channels[cid]?.joined && !readOnly(cid))
	}
	const preview = (el: HTMLElement) => bindReactionPreview(el, reaction)
	const label = () =>
		file() ? (
			<>
				<img class="custom-emoji" src={'/files/' + file()} alt={props.emoji} loading="lazy" decoding="async" />
				<span>{reaction()?.count}</span>
			</>
		) : (
			props.emoji + ' ' + reaction()?.count
		)
	return (
		<span class="Reaction reaction-slot">
			{interactive() ? (
				<button
					ref={preview}
					type="button"
					class="reaction"
					aria-pressed={reaction()?.mine ? 'true' : 'false'}
					onClick={() => {
						const raw = message()
						if (raw) toggleMessageReaction(snapshot(deep(raw)), props.emoji)
					}}
				>
					{label()}
				</button>
			) : (
				<span ref={preview} class="reaction reaction-static">
					{label()}
				</span>
			)}
		</span>
	)
}
