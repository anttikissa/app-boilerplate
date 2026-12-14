// Offer message actions from a long press or the hover bar.
import './MessageMenu.css'
import type { Message } from '../../shared/chat'
import { openAuthModal } from '../routes/Auth'
import { nameOf } from '../../shared/chat'
import { copy } from '../copy'
import { deep, snapshot } from 'solid-js'
import { dialog } from './Dialog'
import { toast } from './Toast'
import { pickEmoji } from './EmojiPicker'
import {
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

function confirmDeleteMessage(m: Message) {
	const cancel = (
		<button type="button" onClick={() => d.close()}>
			{copy.cancel}
		</button>
	) as HTMLButtonElement
	const confirm = (
		<button
			type="button"
			class="danger"
			onClick={async () => {
				confirm.disabled = true
				try {
					await deleteMessage(m.id)
					d.close()
				} catch (e) {
					toast((e as Error).message)
					confirm.disabled = false
				}
			}}
		>
			{copy.delete}
		</button>
	) as HTMLButtonElement
	const d = dialog(
		copy.deleteMessageTitle,
		[
			(<p>{copy.deleteMessageConfirm}</p>) as HTMLParagraphElement,
			(
				<div class="dialog-actions">
					{cancel}
					{confirm}
				</div>
			) as HTMLDivElement,
		],
		cancel,
		'dialog-compact',
	)
}

export function openMessageMenu(
	m: Message,
	anchor: HTMLElement,
	point?: { x: number; y: number },
	opts: { inThread?: boolean } = {},
) {
	anchor.dispatchEvent(new Event('message-menu', { bubbles: true }))
	const mine = new Set(m.reactions.filter((r) => r.mine).map((r) => r.emoji))
	const writable = !readOnly(m.channelId) && (!state.me || !!state.channels[m.channelId]?.joined)
	const reactionButtons = [
		...emojis.map(
			(e) =>
				(
					<button
						type="button"
						class="menu-emoji"
						aria-label={e}
						aria-pressed={mine.has(e) ? 'true' : 'false'}
						onClick={() => {
							d.close()
							toggleMessageReaction(m, e)
						}}
					>
						{e}
					</button>
				) as HTMLButtonElement,
		),
		(
			<button
				type="button"
				class="menu-emoji menu-emoji-add"
				aria-label={copy.moreReactions}
				title={copy.moreReactions}
				onClick={(ev: MouseEvent) => {
					const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect()
					d.close()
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
		) as HTMLButtonElement,
	]
	const replyButton =
		m.kind || opts.inThread
			? null
			: ((
					<button
						type="button"
						class="menu-item"
						onClick={() => {
							d.close()
							openThreadRoute(m.channelId, m.threadId ?? m.id)
						}}
					>
						{replyIcon()}
						<span>{copy.replyInThread}</span>
					</button>
				) as HTMLButtonElement)
	const openChannelButton =
		!m.kind && opts.inThread && (!m.threadId || m.alsoSend)
			? ((
					<button
						type="button"
						class="menu-item"
						onClick={() => {
							d.close()
							openInChannel(m.channelId, m.id)
						}}
					>
						{replyIcon()}
						<span>{copy.openInChannel}</span>
					</button>
				) as HTMLButtonElement)
			: null
	const unreadButton =
		!m.kind && !m.deletedAt && state.me && state.channels[m.channelId]?.joined
			? ((
					<button
						type="button"
						class="menu-item"
						onClick={() => {
							d.close()
							markUnreadFor(m, !!opts.inThread)
						}}
					>
						{unreadIcon()}
						<span>{copy.markAsUnread}</span>
					</button>
				) as HTMLButtonElement)
			: null
	const pinButton =
		writable && !state.channels[m.channelId]?.mirror && !m.kind && state.me && state.channels[m.channelId]?.joined
			? ((
					<button
						type="button"
						class="menu-item"
						onClick={() => {
							d.close()
							;(m.pinned ? unpinMessage(m.id) : pinMessage(m.id)).catch((x) => toast(x.message))
						}}
					>
						{pinIcon()}
						<span>{m.pinned ? copy.unpin : copy.pin}</span>
					</button>
				) as HTMLButtonElement)
			: null
	const copyButton = m.text
		? ((
				<button
					type="button"
					class="menu-item"
					onClick={() => {
						d.close()
						navigator.clipboard.writeText(m.text).then(
							() => toast(copy.textCopied),
							(x) => toast(x.message),
						)
					}}
				>
					{textIcon()}
					<span>{copy.copyText}</span>
				</button>
			) as HTMLButtonElement)
		: null
	const isOwn = writable && !m.kind && m.author.id === state.me?.id
	const editButton = isOwn
		? ((
				<button
					type="button"
					class="menu-item"
					onClick={() => {
						d.close()
						setState((s) => void (s.editing = m.id))
					}}
				>
					{editIcon()}
					<span>{copy.edit}</span>
				</button>
			) as HTMLButtonElement)
		: null
	const deleteButton = isOwn
		? ((
				<button
					type="button"
					class="menu-item danger"
					onClick={() => {
						d.close()
						confirmDeleteMessage(m)
					}}
				>
					{deleteIcon()}
					<span>{copy.delete}</span>
				</button>
			) as HTMLButtonElement)
		: null
	const d = (
		<dialog class="MessageMenu message-menu" aria-label={`${nameOf(m.author)} message actions`}>
			{writable && (
				<div class="menu-reactions" role="group" aria-label={copy.react}>
					{reactionButtons}
				</div>
			)}
			{writable &&
				(replyButton || openChannelButton || unreadButton || pinButton || copyButton || editButton || deleteButton) && (
					<div class="menu-divider" role="separator" />
				)}
			{replyButton}
			{openChannelButton}
			{unreadButton}
			{pinButton}
			{copyButton}
			{editButton}
			{deleteButton}
		</dialog>
	) as HTMLDialogElement
	d.tabIndex = -1
	d.addEventListener('click', (e) => {
		if (e.target === d) d.close()
	})
	d.addEventListener('contextmenu', (e) => {
		if (e.target === d) {
			e.preventDefault()
			d.close()
		}
	})
	d.addEventListener('close', () => {
		anchor.classList.remove('menu-open')
		d.remove()
	})
	anchor.classList.add('menu-open')
	document.body.append(d)
	d.showModal()
	if (point && window.innerWidth > 640) {
		d.classList.add('anchored')
		const rect = d.getBoundingClientRect()
		const pad = 8
		const left = Math.min(Math.max(pad, point.x), Math.max(pad, window.innerWidth - rect.width - pad))
		const top = Math.min(Math.max(pad, point.y), Math.max(pad, window.innerHeight - rect.height - pad))
		d.style.left = `${left}px`
		d.style.top = `${top}px`
	}
	if (point) d.focus({ preventScroll: true })
	else (replyButton ?? reactionButtons[0]).focus()
}
