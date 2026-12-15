// Composer :shortcode autocomplete for custom and standard emoji. Wire it before the textarea's own keydown
// listener so Enter and Tab pick an emoji instead of submitting the message.
import './EmojiSuggest.css'
import { For, createSignal } from 'solid-js'
import type { SuggestItem } from '../emoji'
import { loadStandardEmoji, rememberEmoji, searchEmojiSuggest, standardEmojiReady } from '../emoji'

// The :shortcode being typed right before the caret (at least 2 chars after start of text, whitespace, or "(").
const typing = (input: HTMLTextAreaElement) =>
	/(?:^|[\s(]):([\p{L}\p{M}\p{N}_+-]{2,32})$/u.exec(input.value.slice(0, input.selectionStart))

let seq = 0

export function emojiSuggest(input: HTMLTextAreaElement) {
	const listId = `emoji-suggest-${++seq}`
	const [shown, setShown] = createSignal<SuggestItem[]>([])
	const [active, setActive] = createSignal(0)
	let open = false

	const close = () => {
		if (!open && el.hidden) return
		open = false
		el.hidden = true
		if (input.getAttribute('aria-activedescendant')?.startsWith(listId)) {
			input.removeAttribute('aria-activedescendant')
		}
	}

	const pick = (item: SuggestItem) => {
		const m = typing(input)
		if (!m) return close()
		const end = input.selectionStart
		const start = end - (m[1].length + 1)
		const text = item.kind === 'custom' ? `${item.code} ` : `${item.glyph} `
		input.setRangeText(text, start, end, 'end')
		rememberEmoji(item.key)
		close()
		input.focus({ preventScroll: true })
	}

	const el = (
		<div class="EmojiSuggest Mentions mention-list emoji-suggest" id={listId} role="listbox" hidden={true}>
			<For each={shown()} keyed={(item) => item.key}>
				{(item, i) => (
					<div
						id={`${listId}-${i()}`}
						class="mention-option emoji-suggest-option"
						role="option"
						aria-selected={i() === active() ? 'true' : 'false'}
						onMouseDown={(e: MouseEvent) => e.preventDefault()}
						onClick={() => pick(item())}
					>
						<span class="emoji-suggest-preview" aria-hidden="true">
							{(() => {
								const it = item()
								return it.kind === 'custom' ? <img src={`/files/${it.file}`} alt="" decoding="async" /> : it.glyph
							})()}
						</span>
						<span class="mention-name">{item().code}</span>
						<span class="mention-username">{item().sub}</span>
					</div>
				)}
			</For>
		</div>
	) as HTMLDivElement

	// Signal reads lag until the next flush, so the highlighted row comes in as an argument.
	const render = (at = active()) => {
		const m = typing(input)
		if (!m) return close()
		const list = searchEmojiSuggest(m[1], 8)
		if (!list.length) return close()
		at = Math.min(at, list.length - 1)
		open = true
		setShown(list)
		setActive(at)
		el.hidden = false
		input.setAttribute('aria-activedescendant', `${listId}-${at}`)
	}

	input.addEventListener('input', () => {
		const m = typing(input)
		if (!m) return close()
		render(open ? active() : 0)
		if (!standardEmojiReady()) {
			loadStandardEmoji().then(
				() => {
					if (typing(input)) render()
				},
				() => {},
			)
		}
	})
	input.addEventListener('blur', close)
	input.addEventListener('keydown', (e) => {
		if (el.hidden || e.isComposing) return
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			render((active() + (e.key === 'ArrowDown' ? 1 : shown().length - 1)) % shown().length)
		} else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
			pick(shown()[active()])
		} else if (e.key === 'Escape') {
			close()
		} else return
		e.preventDefault()
		e.stopImmediatePropagation()
	})
	return el
}
