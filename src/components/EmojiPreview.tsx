// Compact page-themed emoji preview card for inline custom emoji and reaction pills. Anchors clear of message
// text, stays silent while the pointer drags to select text, and supports touch tap/long-press (inline) and long-press (reactions).
import './EmojiPreview.css'
import type { Reaction } from '../../shared/chat'
import { nameOf } from '../../shared/chat'
import { copy } from '../copy'
import { emojiInfo, loadStandardEmoji, standardEmojiReady } from '../emoji'
import { Show, createSignal, flush } from 'solid-js'

let preview!: HTMLDivElement
const [shown, setShown] = createSignal<{ key: string; reaction: Reaction | null }>()
let activeAnchor: HTMLElement | null = null
let locked = false
let hoverTimer: ReturnType<typeof setTimeout> | undefined

// Tracks an active mouse drag so selecting text across inline emoji never flashes a hover highlight or popup.
let mouseDown = false
let dragStartX = 0
let dragStartY = 0
let pointerDragging = false
let selectionChangedDuringPress = false
let suppressInlineClick = false

function setSelecting(active: boolean) {
	document.body.classList.toggle('selecting', active)
	if (active) {
		clearTimeout(hoverTimer)
		hideEmojiPreview()
	}
}

window.addEventListener(
	'pointerdown',
	(e) => {
		if (e.pointerType === 'mouse' && e.button === 0) {
			mouseDown = true
			pointerDragging = false
			selectionChangedDuringPress = false
			suppressInlineClick = false
			dragStartX = e.clientX
			dragStartY = e.clientY
			clearTimeout(hoverTimer)
		}
		if (activeAnchor && !preview.contains(e.target as Node) && !activeAnchor.contains(e.target as Node)) {
			hideEmojiPreview()
		}
	},
	true,
)
window.addEventListener(
	'pointermove',
	(e) => {
		if (mouseDown && !pointerDragging && Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY) > 3) {
			pointerDragging = true
			setSelecting(true)
		}
	},
	true,
)
window.addEventListener(
	'pointerup',
	() => {
		if (!mouseDown) return
		suppressInlineClick = pointerDragging || selectionChangedDuringPress
		mouseDown = false
		pointerDragging = false
		setSelecting(false)
		if (suppressInlineClick) setTimeout(() => (suppressInlineClick = false), 0)
	},
	true,
)
window.addEventListener(
	'pointercancel',
	() => {
		mouseDown = false
		pointerDragging = false
		setSelecting(false)
	},
	true,
)
document.addEventListener('selectionchange', () => {
	if (mouseDown) selectionChangedDuringPress = true
	clearTimeout(hoverTimer)
	hideEmojiPreview()
})
window.addEventListener('scroll', () => hideEmojiPreview(), true)
window.addEventListener('keydown', (e) => e.key === 'Escape' && hideEmojiPreview())

function formatReactors(users: Reaction['users']): string {
	const names = users.map(nameOf)
	if (names.length === 0) return ''
	if (names.length === 1) return names[0]
	if (names.length === 2) return `${names[0]} and ${names[1]}`
	if (names.length <= 5) return `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`
	return `${names.slice(0, 5).join(', ')}, ${copy.andOthers(names.length - 5)}`
}

// Anchors clear of message text: below reaction pills (flipping above the message row only near viewport bottom),
// and below or above the message body for inline emoji so the preview never covers the sentence being read.
function positionClearOfMessage(anchor: HTMLElement, preferBelow: boolean) {
	const a = anchor.getBoundingClientRect()
	const r = preview.getBoundingClientRect()
	const msg = anchor.closest<HTMLElement>('.message')
	const msgText = msg?.querySelector<HTMLElement>('.text')?.getBoundingClientRect()
	const msgRect = msg?.getBoundingClientRect()

	const left = Math.min(Math.max(8, a.left + a.width / 2 - r.width / 2), innerWidth - r.width - 8)
	let top: number

	if (preferBelow) {
		if (a.bottom + 6 + r.height <= innerHeight - 8) top = a.bottom + 6
		else if (msgRect && msgRect.top - r.height - 6 >= 8) top = msgRect.top - r.height - 6
		else top = Math.max(8, a.top - r.height - 6)
	} else {
		const avoid = msgText && msgText.height <= 120 ? msgText : a
		if (avoid.bottom + 6 + r.height <= innerHeight - 8) top = avoid.bottom + 6
		else if (avoid.top - r.height - 6 >= 8) top = avoid.top - r.height - 6
		else top = Math.max(8, a.bottom + 6)
	}

	preview.style.left = `${left}px`
	preview.style.top = `${top}px`
}

export function hideEmojiPreview() {
	clearTimeout(hoverTimer)
	if (activeAnchor && preview.matches(':popover-open')) preview.hidePopover()
	activeAnchor = null
	locked = false
}

function showEmojiPreview(anchor: HTMLElement, key: string, reaction: Reaction | null, lock: boolean) {
	activeAnchor = anchor
	locked = lock
	const info = emojiInfo(key)
	setShown({ key, reaction })
	flush()
	if (!preview.matches(':popover-open')) preview.showPopover()
	positionClearOfMessage(anchor, !!reaction)

	// Load /emoji.txt lazily once so Unicode reaction pills upgrade from raw glyph to :shortcode: automatically.
	if (info.kind === 'unicode' && !standardEmojiReady()) {
		loadStandardEmoji().then(
			() => {
				if (activeAnchor === anchor && preview.matches(':popover-open')) {
					showEmojiPreview(anchor, key, reaction, locked)
				}
			},
			() => {},
		)
	}
}

// Shared touch long-press helper for inline emoji and reaction pills: opens the preview on hold, suppresses the
// mobile context menu, and swallows the trailing synthetic click so releasing the finger does not toggle it off.
function bindTouchLongPress(el: HTMLElement, onLongPress: () => void, onTap?: () => void) {
	let lpTimer: ReturnType<typeof setTimeout> | undefined
	let lpFired = false
	let startX = 0
	let startY = 0

	el.addEventListener('pointerdown', (e) => {
		if (e.pointerType === 'mouse') return
		lpFired = false
		startX = e.clientX
		startY = e.clientY
		clearTimeout(lpTimer)
		lpTimer = setTimeout(() => {
			lpFired = true
			onLongPress()
		}, 420)
	})
	el.addEventListener('pointermove', (e) => {
		if (lpTimer && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
			clearTimeout(lpTimer)
			lpTimer = undefined
		}
	})
	const stopLp = () => {
		clearTimeout(lpTimer)
		lpTimer = undefined
	}
	el.addEventListener('pointerup', stopLp)
	el.addEventListener('pointercancel', stopLp)
	el.addEventListener('contextmenu', (e) => {
		if (!matchMedia('(hover: hover)').matches) {
			e.preventDefault()
			e.stopPropagation()
		}
	})
	el.addEventListener(
		'click',
		(e) => {
			if (lpFired) {
				lpFired = false
				e.preventDefault()
				e.stopImmediatePropagation()
			} else {
				onTap?.()
			}
		},
		true,
	)
}

// Inline custom emoji in message text: tap or long-press on touch, or clean click/hover-pause on desktop,
// opens the preview; dragging to select text never triggers it.
export function bindInlineEmojiPreview(el: HTMLElement, name: string) {
	const key = `:${name}:`
	bindTouchLongPress(el, () => showEmojiPreview(el, key, null, true))
	el.addEventListener('pointerenter', (e) => {
		if (e.pointerType !== 'mouse' || e.buttons !== 0 || mouseDown || locked) return
		clearTimeout(hoverTimer)
		hoverTimer = setTimeout(() => {
			if (mouseDown || pointerDragging) return
			showEmojiPreview(el, key, null, false)
		}, 220)
	})
	el.addEventListener('pointerleave', (e) => {
		if (e.pointerType !== 'mouse' || locked) return
		clearTimeout(hoverTimer)
		hoverTimer = setTimeout(() => hideEmojiPreview(), 100)
	})
	el.addEventListener('click', (e) => {
		if (suppressInlineClick || e.detail > 1 || e.shiftKey) {
			suppressInlineClick = false
			return
		}
		e.stopPropagation()
		if (activeAnchor === el && locked) return hideEmojiPreview()
		showEmojiPreview(el, key, null, true)
	})
	el.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault()
			if (activeAnchor === el && locked) return hideEmojiPreview()
			showEmojiPreview(el, key, null, true)
		}
	})
}

// Reaction pill: desktop hover and touch long-press show who reacted and the enlarged emoji; tap/click always toggles.
export function bindReactionPreview(el: HTMLElement, read: () => Reaction | undefined) {
	bindTouchLongPress(
		el,
		() => {
			const r = read()
			if (r) showEmojiPreview(el, r.emoji, r, true)
		},
		hideEmojiPreview,
	)
	el.addEventListener('pointerenter', (e) => {
		if (e.pointerType !== 'mouse' || e.buttons !== 0 || mouseDown) return
		const r = read()
		if (!r) return
		clearTimeout(hoverTimer)
		showEmojiPreview(el, r.emoji, r, false)
	})
	el.addEventListener('pointerleave', (e) => {
		if (e.pointerType !== 'mouse' || locked) return
		clearTimeout(hoverTimer)
		hoverTimer = setTimeout(() => hideEmojiPreview(), 100)
	})
}

// Rendered once in the workspace; the bind functions above choose what it shows and where.
export default function EmojiPreview() {
	return (
		<div ref={preview} class="EmojiPreview emoji-preview" role="tooltip" popover="manual">
			<Show when={shown()}>
				{(s) => {
					const info = () => emojiInfo(s().key)
					const aliases = () => {
						const i = info()
						return i.kind === 'custom' ? i.aliases.slice(0, 4) : []
					}
					return (
						<>
							{(() => {
								const i = info()
								return i.kind === 'custom' ? (
									<div class="emoji-preview-stage">
										<img src={`/files/${i.file}`} alt={i.code} decoding="async" />
									</div>
								) : (
									<div class="emoji-preview-stage glyph">{i.glyph}</div>
								)
							})()}
							<div class="emoji-preview-meta">
								<Show when={s().reaction} fallback={<div class="emoji-preview-code">{info().code}</div>}>
									{(reaction) => (
										<>
											<Show when={formatReactors(reaction().users)}>
												{(who) => <div class="emoji-preview-who">{who()}</div>}
											</Show>
											<div class="emoji-preview-sub">{copy.reactedWith(info().code)}</div>
										</>
									)}
								</Show>
								<Show when={aliases().length}>
									<div class="emoji-preview-sub">
										{copy.alsoEmoji(
											aliases()
												.map((a) => `:${a}:`)
												.join(', '),
										)}
									</div>
								</Show>
							</div>
						</>
					)
				}}
			</Show>
		</div>
	)
}
