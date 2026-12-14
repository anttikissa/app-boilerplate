// Render confirmed and pending messages in channels and threads.
import './MessageRow.css'
import type { Attachment, Preview } from '../../shared/chat'
import { openAuthModal } from '../routes/Auth'
import { isImage, isVideo, nameOf, systemText } from '../../shared/chat'
import Avatar from './Avatar'
import { createEffect, Show, For, deep, onCleanup, snapshot } from 'solid-js'
import { copy } from '../copy'
import { dialog } from './Dialog'
import { messageNodes } from './Mentions'
import { pickEmoji } from './EmojiPicker'
import { tooltip } from './Tooltip'
import {
	discardSend,
	editMessage,
	firstUnreadId,
	openInChannel,
	openThreadRoute,
	sendAgain,
	shownStatus,
	send,
	setState,
	state,
	readOnly,
	threadOf,
} from '../state'
import { bindProfileTrigger } from '../lib/profile'
import HoverBar from './HoverBar'
import BroadcastBanner from './BroadcastBanner'
import ThreadStrip from './ThreadStrip'
import { openViewer } from './Viewer'
import { time, clockTime, fullTime } from '../lib/time'
import { markUnreadFor } from '../lib/unread'
import { menuIcon, pinIcon, fileIconPaths } from '../lib/icons'
import { toggleMessageReaction, Reaction } from './Reaction'
import { messageEditor } from './MessageEditor'
import { openMessageMenu } from './MessageMenu'
function pendingMessageView(id: string) {
	const pending = state.pendingSends[id]
	const author = state.me!
	const photo = <Avatar user={author} />
	const status = (<span class="meta" role="status" />) as HTMLSpanElement
	const recovery = (<div />) as HTMLDivElement
	createEffect(
		() => (state.pendingSends[id]?.refusal ? 'refused' : state.pendingSends[id]?.uncertain ? 'uncertain' : ''),
		(kind) => {
			if (!kind) return recovery.replaceChildren()
			const uncertain = kind === 'uncertain'
			const action = uncertain ? () => sendAgain(id) : () => editPendingMessage(id)
			recovery.replaceChildren(
				...(uncertain ? [(<p class="meta">{copy.mayHavePosted}</p>) as HTMLParagraphElement] : []),
				(
					<div class="actions">
						<button type="button" class="quiet" onClick={action}>
							{uncertain ? copy.sendAgain : copy.edit}
						</button>
						<button type="button" class="quiet" onClick={() => discardSend(id)}>
							{copy.discard}
						</button>
					</div>
				) as HTMLDivElement,
			)
		},
	)
	createEffect(
		() => {
			const p = state.pendingSends[id]
			return p?.refusal ?? (p?.uncertain ? copy.notConfirmed : p?.late ? copy.stillWaiting : copy.sending)
		},
		(label) => void (status.textContent = label),
	)
	return (
		<article class="MessageRow message pending-message">
			<div class="message-row">
				<div class="gutter">{photo}</div>
				<div class="message-main">
					<header>
						<span class="nick">{nameOf(author)}</span>
						{status}
					</header>
					<p class="text">
						{pending.text.split(/\n\s*\n/).map((p) => (
							<span class="para">{p}</span>
						))}
					</p>
					{pending.files.length ? <div class="files">{pending.files.map((f) => fileView(id, f))}</div> : null}
					{recovery}
				</div>
			</div>
		</article>
	) as HTMLElement
}

function editPendingMessage(id: string) {
	const p = snapshot(deep(state.pendingSends[id]))
	const editor = messageEditor(
		p,
		(text, files) => {
			send(p.channelId, text, files, p.threadId, p.alsoSend)
			discardSend(id)
			d.close()
		},
		() => d.close(),
		true,
	)
	const d = dialog(copy.edit, [editor.el], editor.input)
	d.addEventListener('close', editor.dispose)
}

export function MessageRow(opts: { id: string; inThread?: boolean; listIds?: () => string[] }) {
	const id = opts.id
	if (state.pendingSends[id]) return pendingMessageView(id)
	const inThread = !!opts.inThread
	const el = (<article class="MessageRow message" id={inThread ? `tm-${id}` : `m-${id}`} />) as HTMLElement
	const currentActionable = () => {
		const raw = state.messages[id]
		if (!raw || raw.deletedAt) return null
		return snapshot(deep(raw))
	}

	let pressTimer: ReturnType<typeof setTimeout> | null = null
	let pressStart: { x: number; y: number } | null = null
	let longPressedAt = 0
	const clearPress = () => {
		if (pressTimer) clearTimeout(pressTimer)
		pressTimer = null
		pressStart = null
	}

	el.addEventListener('pointerdown', (e) => {
		if (e.pointerType !== 'touch' || (e.target as Element)?.closest('button, a, textarea')) return
		if (!currentActionable()) return
		pressStart = { x: e.clientX, y: e.clientY }
		pressTimer = setTimeout(() => {
			const m = currentActionable()
			const point = pressStart
			clearPress()
			if (!m || !point) return
			longPressedAt = Date.now()
			openMessageMenu(m, el, point, { inThread })
		}, 450)
	})
	el.addEventListener('pointermove', (e) => {
		if (!pressStart) return
		if (Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > 10) clearPress()
	})
	el.addEventListener('pointerup', clearPress)
	el.addEventListener('pointercancel', clearPress)

	el.addEventListener('contextmenu', (e) => {
		if ((e.target as Element)?.closest('textarea')) return
		const m = currentActionable()
		if (!m) return
		e.preventDefault()
		if (Date.now() - longPressedAt < 500) return
		openMessageMenu(m, el, e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : undefined, { inThread })
	})

	el.addEventListener('click', (e) => {
		if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
		if ((e.target as Element)?.closest('a, button, input, textarea')) return
		const m = currentActionable()
		if (!m || m.kind || !state.me || !state.channels[m.channelId]?.joined) return
		e.preventDefault()
		markUnreadFor(m, inThread)
	})

	const unreadDivider = (
		<div class="unread-divider" role="separator" hidden={true}>
			<span>{copy.newDivider}</span>
		</div>
	) as HTMLDivElement
	createEffect(
		() => inThread && isUnreadDividerTarget(id, opts.listIds, inThread),
		(show) => {
			unreadDivider.hidden = !show
			el.classList.toggle('has-unread-divider', show)
		},
	)

	const hoverBar = HoverBar({
		id,
		inThread,
		onReact: (m, emoji) => toggleMessageReaction(snapshot(deep(m)), emoji),
		onPickReact: (m, btn) => {
			if (!state.me) return openAuthModal(true, copy.guestReactReason(state.channels[m.channelId]?.name ?? ''))
			pickEmoji(
				btn,
				(emoji) => {
					const latest = state.messages[id]
					if (latest) toggleMessageReaction(snapshot(deep(latest)), emoji)
				},
				{ custom: true },
			)
		},
		onReply: (m) => openThreadRoute(m.channelId, m.threadId ?? m.id),
		onMarkUnread: (m) => markUnreadFor(snapshot(deep(m)), inThread),
		onMore: (m, btn) => {
			const r = btn.getBoundingClientRect()
			openMessageMenu(snapshot(deep(m)), el, { x: r.left, y: r.bottom + 4 }, { inThread })
		},
	}) as HTMLElement
	const pinSlot = (<div class="pin-slot" hidden={true} />) as HTMLDivElement
	const broadcastBanner = inThread ? null : (BroadcastBanner({ id }) as HTMLElement)
	const alsoSentEl = inThread
		? ((
				<button
					type="button"
					class="also-sent-note"
					hidden={true}
					onClick={() => {
						const m = state.messages[id]
						if (m) openInChannel(m.channelId, m.id)
					}}
				/>
			) as HTMLButtonElement)
		: null
	if (alsoSentEl) tooltip(alsoSentEl, () => copy.openInChannel)
	const avatarEl = <Show when={state.messages[id]?.author}>{(author) => <Avatar user={author()} />}</Show>
	const avatarBtn = (
		<button type="button" class="avatar-button">
			{avatarEl}
		</button>
	) as HTMLButtonElement
	const gutterTime = (<time class="gutter-time" />) as HTMLTimeElement
	const nick = (<button type="button" class="nick" />) as HTMLButtonElement
	bindProfileTrigger(avatarBtn, () => state.messages[id]?.author)
	bindProfileTrigger(nick, () => state.messages[id]?.author)
	const statusEl = (<button type="button" class="status-emoji" hidden={true} />) as HTMLButtonElement
	const timeEl = (<time />) as HTMLTimeElement
	const timeWrap = inThread
		? ((
				<button
					type="button"
					class="time-link"
					onClick={() => {
						const m = state.messages[id]
						if (m && (!m.threadId || m.alsoSend)) openInChannel(m.channelId, m.id)
					}}
				>
					{timeEl}
				</button>
			) as HTMLButtonElement)
		: timeEl
	if (inThread) {
		tooltip(timeWrap as HTMLElement, () => {
			const m = state.messages[id]
			if (!m || (m.threadId && !m.alsoSend)) return ''
			return `${copy.openInChannel}\n${fullTime(m.createdAt, state.clock)}`
		})
		createEffect(
			() => {
				const m = state.messages[id]
				return !!m && (!m.threadId || m.alsoSend)
			},
			(inChannel) => {
				;(timeWrap as HTMLButtonElement).disabled = !inChannel
				timeWrap.classList.toggle('is-link', inChannel)
				if (inChannel) timeWrap.setAttribute('aria-label', copy.openInChannel)
				else timeWrap.removeAttribute('aria-label')
			},
		)
	}
	const editedEl = (
		<span class="edited" hidden={true}>
			{copy.edited}
		</span>
	) as HTMLSpanElement
	const bodyEl = (<p class="text" />) as HTMLParagraphElement
	const editSlot = (<div class="edit-slot" hidden={true} />) as HTMLDivElement
	const filesEl = (<div class="files" hidden={true} />) as HTMLDivElement
	const previewsEl = (<div class="previews" hidden={true} />) as HTMLDivElement
	const reactionPillsEl = (
		<span class="reaction-pills">
			<For each={state.messages[id]?.reactions.map((r) => r.emoji) ?? []}>
				{(emoji) => <Reaction messageId={id} emoji={emoji} />}
			</For>
		</span>
	)
	const reactionAddBtn: HTMLButtonElement = (
		<button
			type="button"
			class="reaction-add"
			aria-label={copy.react}
			title={copy.react}
			onClick={() => {
				const raw = state.messages[id]
				if (!raw) return
				if (!state.me) return openAuthModal(true, copy.guestReactReason(state.channels[raw.channelId]?.name ?? ''))
				pickEmoji(
					reactionAddBtn,
					(emoji) => {
						const latest = state.messages[id]
						if (latest) toggleMessageReaction(snapshot(deep(latest)), emoji)
					},
					{ custom: true },
				)
			}}
		>
			+
		</button>
	) as HTMLButtonElement
	const reactionsEl = (
		<div class="reactions" hidden={true}>
			{reactionPillsEl}
			{reactionAddBtn}
		</div>
	) as HTMLDivElement
	const threadStrip = inThread ? null : (ThreadStrip({ id }) as HTMLElement)

	el.append(unreadDivider, hoverBar, pinSlot)
	if (broadcastBanner) el.append(broadcastBanner)
	if (alsoSentEl) el.append(alsoSentEl)
	el.append(
		(
			<div class="message-row">
				<div class="gutter">
					{avatarBtn}
					{gutterTime}
				</div>
				<div class="message-main">
					<header>
						{nick}
						{statusEl}
						{timeWrap}
						{editedEl}
					</header>
					{bodyEl}
					{editSlot}
					{filesEl}
					{previewsEl}
					{reactionsEl}
					{threadStrip}
				</div>
			</div>
		) as HTMLDivElement,
	)

	createEffect(
		() => {
			const a = state.messages[id]?.author
			return a ? ([a.photo, a.username, a.displayName] as const) : null
		},
		(v) => {
			if (!v) return
			const author = state.messages[id]!.author
			const deleted = author.username.startsWith('deleted-')
			avatarBtn.disabled = deleted
			avatarBtn.setAttribute('aria-label', copy.openProfileOf(nameOf(author)))
			nick.disabled = deleted
		},
	)
	createEffect(
		() => continues(id, opts.listIds, inThread),
		(c) => void el.classList.toggle('continued', c),
	)

	createEffect(
		() => (state.highlight?.id === id && state.highlight.inThread === inThread ? state.highlight : null),
		(highlighted) => {
			const active = !!highlighted
			el.classList.toggle('highlight', active)
			if (active) requestAnimationFrame(() => el.scrollIntoView({ block: 'center' }))
		},
	)
	createEffect(
		() => !!state.messages[id]?.deletedAt,
		(deleted) => void el.classList.toggle('deleted', deleted),
	)
	createEffect(
		() => {
			const m = state.messages[id]
			if (!m || m.deletedAt || !m.pinned) return null
			return nameOf(m.pinned.by)
		},
		(by) => {
			if (!by) {
				pinSlot.hidden = true
				pinSlot.replaceChildren()
				return
			}
			pinSlot.hidden = false
			pinSlot.replaceChildren(
				(
					<div class="pinned-badge">
						{pinIcon()}
						<span>{copy.pinnedBy(by)}</span>
					</div>
				) as HTMLDivElement,
			)
		},
	)
	if (alsoSentEl) {
		createEffect(
			() => {
				const m = state.messages[id]
				if (!m || !m.threadId || !m.alsoSend) return null
				return state.channels[m.channelId]?.name ?? null
			},
			(name) => {
				alsoSentEl.hidden = !name
				if (name) alsoSentEl.textContent = copy.alsoSentToChannel(name)
			},
		)
	}
	createEffect(
		() => {
			const m = state.messages[id]
			return m ? nameOf(m.author) : ''
		},
		(u) => void (nick.textContent = u),
	)
	const statusTip = () => {
		const st = shownStatus(state.messages[id]?.author.status)
		if (!st) return ''
		const head = `${st.emoji ?? '💬'} ${st.text}`
		return st.expiresAt ? `${head}\n${copy.statusUntil(time(st.expiresAt, state.clock))}` : head
	}
	tooltip(statusEl, statusTip)
	createEffect(
		() => shownStatus(state.messages[id]?.author.status),
		(st) => {
			statusEl.hidden = !st
			statusEl.textContent = st ? (st.emoji ?? '💬') : ''
			if (st) statusEl.setAttribute('aria-label', copy.statusLabel(st.text))
		},
	)
	createEffect(
		() => !!state.messages[id]?.kind,
		(system) => void el.classList.toggle('system', system),
	)
	createEffect(
		() => [state.messages[id]?.createdAt, state.clock] as const,
		([createdAt, clock]) => {
			if (!createdAt) return
			timeEl.setAttribute('datetime', createdAt)
			timeEl.textContent = time(createdAt, clock)
			gutterTime.textContent = clockTime(createdAt, clock)
		},
	)
	createEffect(
		() => !state.messages[id]?.deletedAt && !!state.messages[id]?.editedAt,
		(edited) => void (editedEl.hidden = !edited),
	)
	createEffect(
		() => {
			const m = state.messages[id]
			if (!m) return ''
			if (m.kind) return systemText(m.kind, m.text)
			if (m.deletedAt) return copy.messageDeleted
			const emojiVer = m.text.includes(':') ? state.customEmojiVersion : 0
			return m.mentions.length || emojiVer
				? ([m.text, snapshot(deep(m.mentions)), state.me?.id, emojiVer] as const)
				: m.text
		},
		(v) => {
			const m = state.messages[id]
			const plain = !m || !!m.kind || !!m.deletedAt
			const [text, mentions, me] = typeof v === 'string' ? [v, [], undefined] : v
			const customEmoji = plain || !text.includes(':') ? {} : snapshot(deep(state.customEmoji))
			bodyEl.replaceChildren(
				...text
					.split(/\n\s*\n/)
					.map(
						(p) =>
							(<span class="para">{plain ? [p] : messageNodes(p, mentions, me, customEmoji)}</span>) as HTMLSpanElement,
					),
			)
		},
	)
	let disposeEdit: (() => void) | null = null
	onCleanup(() => disposeEdit?.())
	const syncFilesHidden = () => {
		filesEl.hidden = state.editing === id || !(state.messages[id]?.files.length ?? 0)
	}
	createEffect(
		() => state.messages[id]?.files.map((f) => f.file).join() ?? '',
		() => {
			const files = state.messages[id]?.files ?? []
			syncFilesHidden()
			filesEl.replaceChildren(...files.map((f) => fileView(id, f)))
		},
	)
	createEffect(
		() => JSON.stringify(state.messages[id]?.previews ?? []),
		() => {
			const previews = state.messages[id]?.previews ?? []
			previewsEl.hidden = !previews.length
			previewsEl.replaceChildren(...previews.map(previewView))
		},
	)
	createEffect(
		() => state.editing === id,
		(editing) => {
			bodyEl.hidden = editing
			editSlot.hidden = !editing
			syncFilesHidden()
			disposeEdit?.()
			disposeEdit = null
			if (editing) {
				const editor = messageEditor(
					state.messages[id],
					(text, files) => editMessage(id, text, files),
					() => setState((s) => void (s.editing = null)),
				)
				disposeEdit = editor.dispose
				editSlot.replaceChildren(editor.el)
			} else {
				editSlot.replaceChildren()
			}
		},
	)

	createEffect(
		() => {
			const m = state.messages[id]
			const cid = m?.channelId
			const empty = (m?.reactions.length ?? 0) === 0
			const canReact = !!(cid && !readOnly(cid) && (!state.me || state.channels[cid]?.joined))
			return [empty, canReact] as const
		},
		([empty, canReact]) => {
			reactionsEl.hidden = empty
			reactionAddBtn.hidden = !canReact
		},
	)

	return el
}

// Whether a message continues its author's group: the same person posted the message above it within 5
// minutes on the same day. System messages, broadcast replies, pinned messages, and messages after a
// channel thread strip always start a group.
function isUnreadDividerTarget(id: string, listIds?: () => string[], inThread = false) {
	const m = state.messages[id]
	if (!m || !state.me || m.kind || m.deletedAt) return false
	if (inThread) {
		if (!m.threadId) return false
		const ids = listIds ? listIds() : (state.threads[m.threadId]?.ids ?? [])
		return firstUnreadId(ids, state.threadDividers[m.threadId]) === id
	}
	const ids = listIds ? listIds() : (state.timelines[m.channelId]?.ids ?? [])
	return firstUnreadId(ids, state.channelDividers[m.channelId]) === id
}

function continues(id: string, listIds?: () => string[], inThread = false) {
	const m = state.messages[id]
	if (!m || m.kind || m.pinned || (m.threadId && m.alsoSend)) return false
	if (isUnreadDividerTarget(id, listIds, inThread)) return false
	const ids = listIds ? listIds() : (state.timelines[m.channelId]?.ids ?? [])
	const idx = ids.indexOf(id)
	if (idx <= 0) return false
	const p = state.messages[ids[idx - 1] ?? '']
	if (!p || p.kind || p.author.id !== m.author.id) return false
	if (!inThread && p.thread) return false
	const [a, b] = [new Date(p.createdAt), new Date(m.createdAt)]
	return b.getTime() - a.getTime() < 5 * 60_000 && a.toDateString() === b.toDateString()
}

const sizeText = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} kB` : `${(n / 1e6).toFixed(1)} MB`)

// An image or video at its own aspect ratio, so the timeline never shifts while it loads; any other file as a
// download link. A video starts at its first frame (#t), so iOS shows a picture instead of a black box.
function fileView(id: string, f: Attachment) {
	const href = `/files/${f.file}`
	if (isVideo(f))
		return (
			<video
				class="file-video"
				src={`${href}#t=0.001`}
				controls={true}
				playsinline={true}
				preload="metadata"
				style={f.w && f.h ? `--w: ${f.w}; --h: ${f.h}` : undefined}
			/>
		) as HTMLVideoElement
	if (f.w && f.h)
		return (
			<a
				class="file-image"
				href={href}
				target="_blank"
				rel="noopener"
				onClick={(e: MouseEvent) => {
					if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !state.messages[id]) return
					e.preventDefault()
					openGallery(id, f.file)
				}}
			>
				<img src={href} alt={f.name} width={f.w} height={f.h} style={`--w: ${f.w}; --h: ${f.h}`} loading="lazy" />
			</a>
		) as HTMLAnchorElement
	return (
		<a class="file" href={href} download={f.name}>
			{menuIcon(fileIconPaths)}
			<span class="file-name">{f.name}</span>
			<span class="file-size">{sizeText(f.size)}</span>
		</a>
	) as HTMLAnchorElement
}

// A link's card: site, linked title, a short summary, and its image.
function previewView(p: Preview) {
	const link = { href: p.url, target: '_blank', rel: 'noopener noreferrer' }
	return (
		<div class="preview">
			{p.site ? <div class="preview-site">{p.site}</div> : null}
			{p.title ? (
				<a class="preview-title" {...link}>
					{p.title}
				</a>
			) : null}
			{p.text ? <p class="preview-text">{p.text}</p> : null}
			{p.image?.w && p.image.h ? (
				<a class="preview-image" {...link}>
					<img
						src={`/files/${p.image.file}`}
						alt=""
						width={p.image.w}
						height={p.image.h}
						style={`--w: ${p.image.w}; --h: ${p.image.h}`}
						loading="lazy"
					/>
				</a>
			) : null}
		</div>
	) as HTMLDivElement
}

// Opens the viewer on one image, with every loaded image of the channel or open thread to turn through.
function openGallery(id: string, file: string) {
	const msg = state.messages[id]
	if (!msg) return
	const tid = threadOf(state.path)
	const ids =
		tid && (id === tid || msg.threadId === tid)
			? [tid, ...(state.threads[tid]?.ids ?? [])]
			: (state.timelines[msg.channelId]?.ids ?? [])
	const items = ids.flatMap((mid) => {
		const m = state.messages[mid]
		if (!m || m.deletedAt) return []
		return m.files.filter(isImage).map((f) => ({
			key: `${mid}/${f.file}`,
			src: `/files/${f.file}`,
			w: f.w!,
			h: f.h!,
			alt: f.name,
			title: nameOf(m.author),
			subtitle: time(m.createdAt, state.clock),
		}))
	})
	openViewer(
		items,
		Math.max(
			0,
			items.findIndex((it) => it.key === `${id}/${file}`),
		),
		copy,
	)
}
