// Resolve profile details and manage hover and tap triggers.
import { render } from '@solidjs/web'
import { type Profile, type User } from '../../shared/chat'
import ProfileCard from '../components/ProfileCard'
import { loadProfile, openProfile, state } from '../state'

export type BasicUser = {
	username: string
	displayName?: string | null
	photo?: string | null
	status?: User['status']
}

let statusOpener: (() => void) | null = null
export function setStatusOpener(fn: () => void) {
	statusOpener = fn
}
export const openStatus = () => statusOpener?.()

const isMobile = () => matchMedia('(max-width: 40em)').matches
const canHover = () => matchMedia('(hover: hover)').matches

// Finds any loaded author summary matching username so quick cards and the panel paint immediately while fetching.
export function knownUser(username: string, fallback?: BasicUser | null): User | Profile | null {
	const key = username.toLowerCase()
	if (state.profiles[key]) return state.profiles[key]!
	if (state.me?.username.toLowerCase() === key) return state.me
	for (const m of Object.values(state.messages)) {
		if (m.author.username.toLowerCase() === key) return m.author
		if (m.threadParent?.author.username.toLowerCase() === key) return m.threadParent.author
		const participant = m.thread?.participants.find((u) => u.username.toLowerCase() === key)
		if (participant) return participant
	}
	if (!fallback) return null
	return {
		id: '',
		username: fallback.username,
		displayName: fallback.displayName ?? null,
		photo: fallback.photo ?? null,
		status: fallback.status ?? null,
	}
}

export const isFullProfile = (u: User | Profile | null): u is Profile => !!u && 'fields' in u
export const isOwn = (username: string) => !!state.me && state.me.username.toLowerCase() === username.toLowerCase()

// --- Desktop hover quick card ---

let popover: { el: HTMLElement; username: string; trigger: HTMLElement; dispose: () => void } | null = null
let hoverTimer: ReturnType<typeof setTimeout> | null = null
let hideTimer: ReturnType<typeof setTimeout> | null = null

export const quickCardOpen = () => !!popover
function clearHoverTimer() {
	if (hoverTimer) clearTimeout(hoverTimer)
	hoverTimer = null
}
function clearHideTimer() {
	if (hideTimer) clearTimeout(hideTimer)
	hideTimer = null
}
export function hideQuickCard() {
	clearHoverTimer()
	clearHideTimer()
	if (!popover) return
	popover.dispose()
	popover.el.remove()
	popover = null
}
function scheduleHideQuickCard() {
	clearHideTimer()
	hideTimer = setTimeout(hideQuickCard, 260)
}

function showHoverCard(trigger: HTMLElement, fallback: BasicUser) {
	const key = fallback.username.toLowerCase()
	if (key.startsWith('deleted-')) return
	if (popover && popover.username === key && popover.trigger === trigger) {
		clearHideTimer()
		return
	}
	hideQuickCard()
	loadProfile(key)
	const host = document.createElement('div')
	document.body.append(host)
	const dispose = render(
		() =>
			ProfileCard({
				username: key,
				fallback,
				trigger,
				onEnter: clearHideTimer,
				onLeave: scheduleHideQuickCard,
			}),
		host,
	)
	popover = { el: host, username: key, trigger, dispose }
}

document.addEventListener('keydown', (e) => {
	if (e.key === 'Escape' && popover) hideQuickCard()
})
document.addEventListener('pointerdown', (e) => {
	if (!popover) return
	const target = e.target as Node | null
	if (target && (popover.el.contains(target) || popover.trigger.contains(target))) return
	hideQuickCard()
})
window.addEventListener(
	'scroll',
	(e) => {
		if (!popover) return
		if (e.target instanceof Node && popover.el.contains(e.target)) return
		hideQuickCard()
	},
	true,
)

// Wires hover quick card (desktop) and click/tap trigger on any author avatar, name, or @mention button.
export function bindProfileTrigger(
	el: HTMLElement,
	getUser: () => BasicUser | null | undefined,
	opts?: { hover?: boolean },
) {
	el.addEventListener('click', (e) => {
		const u = getUser()
		if (!u || u.username.startsWith('deleted-')) return
		e.stopPropagation()
		hideQuickCard()
		openProfile(u.username)
	})
	if (opts?.hover === false) return
	el.addEventListener('pointerenter', (e) => {
		if (e.pointerType === 'touch' || !canHover() || isMobile()) return
		const u = getUser()
		if (!u || u.username.startsWith('deleted-')) return
		clearHideTimer()
		clearHoverTimer()
		hoverTimer = setTimeout(() => {
			hoverTimer = null
			const cur = getUser()
			if (cur && el.isConnected && !document.querySelector('dialog[open]')) showHoverCard(el, cur)
		}, 320)
	})
	el.addEventListener('pointerleave', () => {
		clearHoverTimer()
		if (popover?.trigger === el) scheduleHideQuickCard()
	})
}
