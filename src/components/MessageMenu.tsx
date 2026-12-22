// Offer message actions from a long press or the hover bar.
import './MessageMenu.css'
import type { Message } from '../../shared/chat'
import { openAuthModal } from '../routes/Auth'
import { nameOf } from '../../shared/chat'
import { copy } from '../copy'
import { createSignal, deep, For, Show, snapshot } from 'solid-js'
import Dialog from './Dialog'
import { confirmDialog } from './ConfirmDialog'
import { toast } from './Toast'
import { pickEmoji } from './EmojiPicker'
import {
	canManageChannel,
	deleteMessage,
	openInChannel,
	openThreadRoute,
	pinMessage,
	setState,
	state,
	readOnly,
	unpinMessage,
} from '../state'
import { markUnreadFor } from '../lib/unread'
import { replyIcon, textIcon, unreadIcon, pinIcon, editIcon, deleteIcon } from '../lib/icons'
import { toggleMessageReaction } from './Reaction'
const emojis = ['👍', '❤️', '😂', '🎉', '😮', '😢']

type Open = { m: Message; anchor: HTMLElement; point?: { x: number; y: number }; inThread: boolean }
const [menu, setMenu] = createSignal<Open>()

export function openMessageMenu(
	m: Message,
	anchor: HTMLElement,
	point?: { x: number; y: number },
	opts: { inThread?: boolean } = {},
) {
	anchor.dispatchEvent(new Event('message-menu', { bubbles: true }))
	setMenu({ m, anchor, point, inThread: !!opts.inThread })
}

// The open message menu; the app shell renders this once.
export default function MessageMenuDialog() {
	return (
		<Show when={menu()} keyed>
			{(o) => <MessageMenu {...o} />}
		</Show>
	)
}

function MessageMenu(props: Open) {
	const { m, anchor, point, inThread } = props
	let first: HTMLButtonElement | undefined
	const close = () => setMenu()
	// Closes the menu, then runs the action.
	const run = (action: () => void) => () => {
		close()
		action()
	}
	const writable = () => !readOnly(m.channelId) && (!state.me || !!state.channels[m.channelId]?.joined)
	const member = () => !!state.me && !!state.channels[m.channelId]?.joined
	const isOwn = () => writable() && !m.kind && m.author.id === state.me?.id
	const items = () =>
		[
			!m.kind &&
				!inThread && {
					icon: replyIcon,
					label: copy.replyInThread,
					focus: true,
					act: () => openThreadRoute(m.channelId, m.threadId ?? m.id),
				},
			!m.kind &&
				inThread &&
				(!m.threadId || m.alsoSend) && {
					icon: replyIcon,
					label: copy.openInChannel,
					act: () => openInChannel(m.channelId, m.id),
				},
			!m.kind &&
				!m.deletedAt &&
				member() && { icon: unreadIcon, label: copy.markAsUnread, act: () => markUnreadFor(m, inThread) },
			writable() &&
				canManageChannel(m.channelId) &&
				!m.kind &&
				member() && {
					icon: pinIcon,
					label: m.pinned ? copy.unpin : copy.pin,
					act: () => (m.pinned ? unpinMessage(m.id) : pinMessage(m.id)).catch((x) => toast(x.message)),
				},
			!!m.text && {
				icon: textIcon,
				label: copy.copyText,
				act: () =>
					navigator.clipboard.writeText(m.text).then(
						() => toast(copy.textCopied),
						(x) => toast(x.message),
					),
			},
			isOwn() && { icon: editIcon, label: copy.edit, act: () => setState((s) => void (s.editing = m.id)) },
			isOwn() && {
				icon: deleteIcon,
				label: copy.delete,
				danger: true,
				act: async () => {
					if (await confirmDialog(copy.deleteMessageTitle, copy.deleteMessageConfirm, copy.delete, true))
						await deleteMessage(m.id).catch((x) => toast(x.message))
				},
			},
		].filter((x) => !!x)
	const mine = new Set(m.reactions.filter((r) => r.mine).map((r) => r.emoji))
	return (
		<Dialog
			class={point && window.innerWidth > 640 ? 'MessageMenu message-menu anchored' : 'MessageMenu message-menu'}
			onClose={() => {
				anchor.classList.remove('menu-open')
				close()
			}}
			onOpen={(d) => {
				anchor.classList.add('menu-open')
				d.tabIndex = -1
				d.setAttribute('aria-label', `${nameOf(m.author)} message actions`)
				d.addEventListener('contextmenu', (e) => {
					if (e.target !== d) return
					e.preventDefault()
					d.close()
				})
				if (point && window.innerWidth > 640) {
					const rect = d.getBoundingClientRect()
					const pad = 8
					d.style.left = `${Math.min(Math.max(pad, point.x), Math.max(pad, window.innerWidth - rect.width - pad))}px`
					d.style.top = `${Math.min(Math.max(pad, point.y), Math.max(pad, window.innerHeight - rect.height - pad))}px`
				}
				if (point) d.focus({ preventScroll: true })
				else first?.focus()
			}}
		>
			<Show when={writable()}>
				<div class="menu-reactions" role="group" aria-label={copy.react}>
					<For each={emojis}>
						{(e) => (
							<button
								ref={(b) => e === emojis[0] && (first ??= b)}
								type="button"
								class="menu-emoji"
								aria-label={e}
								aria-pressed={mine.has(e) ? 'true' : 'false'}
								onClick={run(() => toggleMessageReaction(m, e))}
							>
								{e}
							</button>
						)}
					</For>
					<button
						type="button"
						class="menu-emoji menu-emoji-add"
						aria-label={copy.moreReactions}
						title={copy.moreReactions}
						onClick={(ev) => {
							const rect = ev.currentTarget.getBoundingClientRect()
							close()
							if (!state.me) return openAuthModal(true, copy.guestReactReason(state.channels[m.channelId]?.name ?? ''))
							pickEmoji(
								anchor,
								(emoji) => {
									const latest = state.messages[m.id] ?? m
									toggleMessageReaction(latest === m ? m : snapshot(deep(latest)), emoji)
								},
								{ custom: true, anchorRect: rect },
							)
						}}
					>
						+
					</button>
				</div>
				<Show when={items().length}>
					<div class="menu-divider" role="separator" />
				</Show>
			</Show>
			<For each={items()}>
				{(item) => (
					<button
						ref={(b) => item.focus && (first = b)}
						type="button"
						class={['menu-item', { danger: !!item.danger }]}
						onClick={run(item.act)}
					>
						{item.icon()}
						<span>{item.label}</span>
					</button>
				)}
			</For>
		</Dialog>
	)
}
