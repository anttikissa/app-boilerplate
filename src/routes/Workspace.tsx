// Keep cached channels mounted across thread changes and restore them on return.
import './Workspace.css'
import Sidebar from '../components/Sidebar'
import { AuthDialog, openAuthModal } from './Auth'
import Activity from './Activity'
import {
	createEffect,
	createRoot,
	createSignal,
	runWithOwner,
	Show,
	getOwner,
	onCleanup,
	onSettled,
	untrack,
} from 'solid-js'
import { copy } from '../copy'

import { toast } from '../components/Toast'
import { topTargetFor, trackKeyboard, typeToFocus } from '../lib/dom'
import {
	channelOf,
	clearLocalDivider,
	closeThread,
	join,
	markChannelRead,
	markThreadRead,
	navigate,
	navigateToMessage,
	setState,
	state,
	readOnly,
	threadOf,
} from '../state'
import Settings from './Settings'
import { applyChatStyle } from '../lib/chatStyle'
import ChatStyle from './ChatStyle'
import Profile from './Profile'
import Thread from './Thread'
import { searching } from '../lib/search'
import Search from './Search'
import { channelTitle } from '../components/ChannelHeader'
import NewChannel from '../components/NewChannel'
import StatusDialog, { openStatus } from '../components/Status'
import EditProfileDialog from '../components/EditProfile'
import { channelView } from './Channel'
import { lockIcon } from '../lib/icons'
import { ChangelogDialog, UpdatePill } from '../components/UpdatePill'
import CropDialog from '../components/Crop'
import ConfirmDialog from '../components/ConfirmDialog'
import MessageMenuDialog from '../components/MessageMenu'
import EmojiPicker from '../components/EmojiPicker'
import EmojiPreview from '../components/EmojiPreview'
export default function Workspace() {
	createEffect(
		() => ({ ...state.chatStyle }),
		(value) => void applyChatStyle(value),
	)
	// Logging in or out reloads the page, so this holds for the page's life.
	const guest = untrack(() => !state.me)
	const [newChannel, setNewChannel] = createSignal(false)
	const channelId = () => channelOf(state.path)
	let content!: HTMLDivElement
	const timelines = new Map<
		string,
		{ el: HTMLElement; stick: () => void; leaveView: () => void; enterView: () => void }
	>()
	// Cached channel views outlive the screen that first showed them, so they get their own owner.
	const views = createRoot(() => getOwner())
	let stickThread!: () => void
	const threadPane = Thread({
		onStick: (fn) => {
			stickThread = fn
		},
		channelTitle,
		onGuestLogIn: () => openAuthModal(false, copy.guestLogInReason),
		onGuestJoin: (name) => openAuthModal(true, copy.guestReplyReason(name)),
		onJoin: (cid) => join(cid).catch((e) => toast(e.message)),
	})
	const mode = () =>
		!guest && state.path === '/activity'
			? 'activity'
			: searching()
				? 'search'
				: state.path.startsWith('/settings')
					? state.path
					: (channelId() ?? 'empty')
	function screen(mode: string) {
		if (mode === 'activity') return <Activity />
		if (mode === 'search') return <Search />
		if (mode === '/settings/chat-style' && !guest) return <ChatStyle />
		if (mode.startsWith('/settings')) {
			if (!guest) return <Settings />
			onSettled(() => openAuthModal(false, copy.guestSettingsReason))
			return <p class="empty">{copy.guestSettingsReason}</p>
		}
		if (mode === 'empty') {
			if (!guest) return <p class="empty">{copy.pickChannel}</p>
			return (
				<div class="empty guest-empty">
					<p>{Object.keys(state.channels).length ? copy.pickChannel : copy.guestEmpty}</p>
					<div class="join-actions">
						<button type="button" onClick={() => openAuthModal(false, copy.guestLogInReason)}>
							{copy.logIn}
						</button>
						<button type="button" class="primary" onClick={() => openAuthModal(true, copy.guestSignUpReason)}>
							{copy.signUp}
						</button>
					</div>
				</div>
			)
		}
		if (!timelines.has(mode)) runWithOwner(views, () => timelines.set(mode, channelView(mode)))
		const view = timelines.get(mode)!

		onCleanup(view.leaveView)
		onSettled(view.enterView)
		return (
			<>
				{view.el}
				{threadPane}
			</>
		)
	}
	createEffect(
		() => {
			const id = channelId()
			return [id, !!(id && state.channels[id]?.joined), threadOf(state.path)] as const
		},
		([id, joined, tid]) => {
			if (!id || !joined || tid || matchMedia('(pointer: coarse)').matches) return
			queueMicrotask(() => {
				if (document.querySelector('dialog[open]') || document.activeElement?.matches('input, textarea')) return
				content.querySelector<HTMLTextAreaElement>(`#composer-${id}`)?.focus({ preventScroll: true })
			})
		},
	)
	typeToFocus(
		() => {
			if (searching()) return content.querySelector<HTMLInputElement>('.Search input')
			const id = channelId()
			if (!id || !state.channels[id]?.joined || readOnly(id)) return null
			if (state.editing) return content.querySelector<HTMLTextAreaElement>('.edit-input')
			const tid = threadOf(state.path)
			if (tid) return content.querySelector<HTMLTextAreaElement>(`#thread-composer-${tid}`)
			return content.querySelector<HTMLTextAreaElement>(`#composer-${id}`)
		},
		() => {
			const id = channelId()
			if (!id || !state.channels[id]?.joined || readOnly(id) || state.editing) return false
			const tid = threadOf(state.path)
			const inThreadComposer = !!document.activeElement?.closest('.Thread')
			const ids =
				tid && (inThreadComposer || !document.activeElement?.closest('.channel'))
					? (state.threads[tid]?.ids ?? [])
					: (state.timelines[id]?.ids ?? [])
			for (let i = ids.length - 1; i >= 0; i--) {
				const m = state.messages[ids[i]]
				if (m && !m.deletedAt && !m.kind && m.author.id === state.me?.id) {
					setState((s) => void (s.editing = m.id))
					return true
				}
			}
			return false
		},
	)
	const activeTopTarget = () => {
		for (const sel of [
			'.Profile:not([hidden]) > .body',
			'.Thread:not([hidden]) .thread-timeline',
			'.channel .timeline',
			'.Search > .scroll',
			'.Activity > .scroll',
			'.Settings > .body',
			'.ChatStyle .controls',
			'.Sidebar .sidebar-body',
		]) {
			const el = document.querySelector<HTMLElement>(sel)
			if (el && el.clientHeight > 0 && el.offsetParent !== null) {
				const target = topTargetFor(el)
				if (target) return target
			}
		}
		return undefined
	}
	const keepComposer = (e: MouseEvent) => {
		if (!matchMedia('(pointer: coarse)').matches || !(e.target instanceof Element)) return
		const field = document.activeElement
		if (!field?.matches('.Composer textarea') || !field.closest('.Channel, .Thread')?.contains(e.target)) return
		if (e.target.closest('textarea, input:not([type=checkbox]), select, [contenteditable]')) return
		e.preventDefault()
	}
	document.addEventListener('mousedown', keepComposer, true)
	onCleanup(() => document.removeEventListener('mousedown', keepComposer, true))
	trackKeyboard({
		onGrow: () => {
			if (document.activeElement?.closest('.Thread .composer')) {
				stickThread()
				return true
			}
			const id = channelId()
			if (!id || !document.activeElement?.closest('.composer')) return false
			timelines.get(id)?.stick()
			return true
		},
		onTopTap: (blurKb) => activeTopTarget()?.go(blurKb),
		isTopJumping: () => !!activeTopTarget()?.active(),
	})
	const onKeyDown = (e: KeyboardEvent) => {
		if (e.key !== 'Escape' || e.defaultPrevented) return
		if (document.querySelector('dialog[open]') || state.editing || state.profile) return
		if (threadOf(state.path)) {
			e.preventDefault()
			closeThread()
		}
	}
	document.addEventListener('keydown', onKeyDown)
	onCleanup(() => document.removeEventListener('keydown', onKeyDown))
	return (
		<div class="Workspace app">
			<Sidebar onNew={() => setNewChannel(true)} onStatus={openStatus} lock={lockIcon} />
			<main>
				<div class="offline" role="status" hidden={state.connected}>
					{copy.reconnecting}
				</div>
				<UpdatePill />
				<div class="content" ref={content}>
					<Show when={mode()} keyed>
						{screen}
					</Show>
				</div>
			</main>
			<Profile onSetStatus={openStatus} />
			<Show when={newChannel()}>
				<NewChannel onClose={() => setNewChannel(false)} />
			</Show>
			<StatusDialog />
			<EditProfileDialog />
			<ChangelogDialog />
			<CropDialog />
			<MessageMenuDialog />
			<EmojiPicker />
			<EmojiPreview />
			<ConfirmDialog />
			<AuthDialog />
		</div>
	)
}
// Links inside the app change the view without a page load.
document.addEventListener('click', (e) => {
	const a = (e.target as Element).closest?.('a')
	if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.origin !== location.origin)
		return
	if (!/^\/(c\/|settings(?:\/chat-style)?$|activity$|$)/.test(a.pathname)) return
	e.preventDefault()
	if (a.matches('.channel .back') && history.state?.fromActivity) return history.back()
	const m = new URLSearchParams(a.search).get('m')
	const cid = channelOf(a.pathname)
	if (m && cid) navigateToMessage(cid, m, threadOf(a.pathname))
	else navigate(a.pathname)
})
// Escape outside dialogs and inputs marks the active thread (if unread) or channel read and clears the "New" divider.
document.addEventListener('keydown', (e) => {
	if (e.key !== 'Escape' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
	if (!state.me || document.querySelector('dialog[open]')) return
	const active = document.activeElement as HTMLElement | null
	if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) return
	const tid = threadOf(state.path)
	if (tid) {
		const tr = state.threadReads[tid]
		if (tr && (tr.unreadCount > 0 || tr.markedUnread)) {
			e.preventDefault()
			void markThreadRead(tid)
			return
		}
		if (state.threadDividers[tid] != null) {
			e.preventDefault()
			clearLocalDivider(null, tid)
			return
		}
	}
	const cid = channelOf(state.path)
	if (!cid) return
	const ch = state.channels[cid]
	if (ch?.joined && (ch.unreadCount > 0 || ch.markedUnread)) {
		e.preventDefault()
		void markChannelRead(cid)
	} else if (state.channelDividers[cid] != null) {
		e.preventDefault()
		clearLocalDivider(cid, null)
	}
})
