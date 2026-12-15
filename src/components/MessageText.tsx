// A message's text as paragraphs, with HTTP(S) links, known :custom_emoji: and @mentions as interactive parts
// rendered in the row's own tree, so they update and dispose with the row.
import type { MessagePart } from '../../shared/chat'
import { messageParts, systemText } from '../../shared/chat'
import { For, Show, deep, snapshot } from 'solid-js'
import { copy } from '../copy'
import { bindInlineEmojiPreview } from './EmojiPreview'
import { bindProfileTrigger } from '../lib/profile'
import { state } from '../state'

export default function MessageText(props: { id: string }) {
	const paragraphs = () => {
		const m = state.messages[props.id]
		if (!m) return []
		const plain = m.kind ? systemText(m.kind, m.text) : m.deletedAt ? copy.messageDeleted : null
		if (plain !== null) return plain.split(/\n\s*\n/).map((text): MessagePart[] => [{ type: 'text', text }])
		const emoji = m.text.includes(':') ? snapshot(deep(state.customEmoji)) : {}
		const mentions = snapshot(deep(m.mentions))
		return m.text.split(/\n\s*\n/).map((p) => messageParts(p, mentions, emoji))
	}
	return (
		<p class="text" hidden={state.editing === props.id}>
			<For each={paragraphs()}>
				{(parts) => (
					<span class="para">
						<For each={parts}>{partView}</For>
					</span>
				)}
			</For>
		</p>
	)
}

// One part; the <For> callback owns it, so the bindings go away with the paragraph.
function partView(part: MessagePart) {
	if (part.type === 'text') return <>{part.text}</>
	if (part.type === 'link')
		return (
			<a class="msg-link" href={part.href} target="_blank" rel="noopener noreferrer">
				{part.text}
			</a>
		)
	if (part.type === 'emoji')
		return (
			<span
				class="inline-emoji"
				role="button"
				tabindex={0}
				aria-label={part.text}
				ref={(el: HTMLSpanElement) => bindInlineEmojiPreview(el, part.emoji.name)}
			>
				<img class="custom-emoji" src={`/files/${part.emoji.file}`} alt={part.text} loading="lazy" decoding="async" />
			</span>
		)
	return (
		<button
			type="button"
			class={['mention', { me: part.user.id === state.me?.id }]}
			ref={(el: HTMLButtonElement) => bindProfileTrigger(el, () => ({ username: part.user.username }))}
		>
			{part.text}
		</button>
	)
}
