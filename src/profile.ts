// User profiles on the web: desktop hover quick card, mobile bottom-sheet quick card, right-hand full
// profile panel (full-screen on mobile), and the modal Edit Profile form.
import { type Profile, type ProfileField, type User, nameOf } from '../shared/chat'
import {
	displayNameProblem,
	maxProfileFields,
	profileFieldLabelProblem,
	profileFieldValueProblem,
	timezoneProblem,
	titleProblem,
} from '../shared/rules'
import { avatar, paintAvatar } from './avatar'
import { copy } from './copy'
import { bind, dialog, h, scope, toast } from './dom'
import { field, form } from './form'
import { chevronLeftIcon } from './threads'
import { type Clock, closeProfile, loadProfile, openProfile, shownStatus, state, updateProfile } from './state'

type BasicUser = {
	username: string
	displayName?: string | null
	photo?: string | null
	status?: User['status']
}

let openStatusModal: (() => void) | null = null
export function setStatusOpener(fn: () => void) {
	openStatusModal = fn
}

const isMobile = () => matchMedia('(max-width: 40em)').matches
const canHover = () => matchMedia('(hover: hover)').matches

function clockIcon() {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
	svg.setAttribute('viewBox', '0 0 16 16')
	svg.setAttribute('width', '15')
	svg.setAttribute('height', '15')
	svg.setAttribute('fill', 'none')
	svg.setAttribute('stroke', 'currentColor')
	svg.setAttribute('stroke-width', '1.5')
	svg.setAttribute('stroke-linecap', 'round')
	svg.setAttribute('stroke-linejoin', 'round')
	svg.setAttribute('aria-hidden', 'true')
	const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
	circle.setAttribute('cx', '8')
	circle.setAttribute('cy', '8')
	circle.setAttribute('r', '6')
	const hands = document.createElementNS('http://www.w3.org/2000/svg', 'path')
	hands.setAttribute('d', 'M8 4.75V8l2.25 1.5')
	svg.append(circle, hands)
	return svg
}

export function formatLocalTime(timezone: string | null | undefined, nowMs: number, clock: Clock): string | null {
	if (!timezone) return null
	try {
		const formatted = new Intl.DateTimeFormat(undefined, {
			hour: 'numeric',
			minute: '2-digit',
			hour12: clock === 'auto' ? undefined : clock === '12',
			timeZone: timezone,
		}).format(new Date(nowMs))
		return copy.localTime(formatted)
	} catch {
		return null
	}
}

function statusTime(iso: string, clock: Clock) {
	const d = new Date(iso)
	const today = d.toDateString() === new Date().toDateString()
	return new Intl.DateTimeFormat(undefined, {
		hour: 'numeric',
		minute: '2-digit',
		...(today ? {} : { month: 'short', day: 'numeric' }),
		hour12: clock === 'auto' ? undefined : clock === '12',
	}).format(d)
}

// Finds any loaded author summary matching username so quick cards and the panel paint immediately while fetching.
function knownUser(username: string, fallback?: BasicUser | null): User | Profile | null {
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

const isFullProfile = (u: User | Profile | null): u is Profile => !!u && 'fields' in u
const isOwn = (username: string) => !!state.me && state.me.username.toLowerCase() === username.toLowerCase()

function paintMetaRows(
	statusRow: HTMLElement,
	timeRow: HTMLElement,
	u: User | Profile | null,
	nowMs: number,
	clock: Clock,
	showExpiry: boolean,
) {
	const st = shownStatus(u?.status)
	statusRow.hidden = !st
	if (st) {
		const expiry =
			showExpiry && st.expiresAt
				? h('span', { class: 'profile-status-until' }, ` · ${copy.statusUntil(statusTime(st.expiresAt, clock))}`)
				: null
		statusRow.replaceChildren(
			h('span', { class: 'profile-status-emoji', 'aria-hidden': 'true' }, st.emoji ?? '💬'),
			h('span', { class: 'profile-status-text' }, st.text, expiry),
		)
	} else {
		statusRow.replaceChildren()
	}

	const local = isFullProfile(u) ? formatLocalTime(u.timezone, nowMs, clock) : null
	timeRow.hidden = !local
	if (local) timeRow.replaceChildren(clockIcon(), h('span', {}, local))
	else timeRow.replaceChildren()
}

// --- Desktop hover quick card ---

let popover: {
	el: HTMLElement
	username: string
	trigger: HTMLElement
	dispose: () => void
} | null = null
let hoverTimer: ReturnType<typeof setTimeout> | null = null
let hideTimer: ReturnType<typeof setTimeout> | null = null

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

function positionPopover(card: HTMLElement, anchor: HTMLElement) {
	const r = anchor.getBoundingClientRect()
	const w = card.offsetWidth || 288
	const hPx = card.offsetHeight || 180
	const pad = 10
	const gap = 8
	const clampLeft = (x: number) => Math.max(pad, Math.min(x, window.innerWidth - w - pad))
	const clampTop = (y: number) => Math.max(pad, Math.min(y, window.innerHeight - hPx - pad))

	const msgEl = anchor.closest<HTMLElement>('.message')
	const msg = msgEl?.getBoundingClientRect() ?? null
	const mainLeft =
		msgEl?.querySelector<HTMLElement>('.message-main')?.getBoundingClientRect().left ?? msg?.left ?? r.left
	let left = clampLeft(r.left)
	let top: number

	if (msg && r.top - msg.top <= 96 && msg.top - hPx - gap >= pad) {
		top = msg.top - hPx - gap
	} else if (msg && msg.bottom - r.bottom <= 160 && msg.bottom + gap + hPx <= window.innerHeight - pad) {
		top = msg.bottom + gap
	} else if (msg && r.left - mainLeft <= 120 && Math.min(r.left, mainLeft) - w - gap >= pad) {
		left = Math.min(r.left, mainLeft) - w - gap
		top = clampTop(r.top)
	} else if (r.top - hPx - gap >= pad) {
		top = r.top - hPx - gap
	} else if (msg && msg.bottom + gap + hPx <= window.innerHeight - pad) {
		top = msg.bottom + gap
	} else {
		top = clampTop(r.bottom + gap)
	}

	card.style.left = `${Math.round(left)}px`
	card.style.top = `${Math.round(top)}px`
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

	const face = avatar('profile-card-avatar')
	const nameEl = h('div', { class: 'profile-card-name' })
	const handleEl = h('div', { class: 'profile-card-handle' })
	const titleEl = h('div', { class: 'profile-card-title' })
	const statusRow = h('div', { class: 'profile-meta-row', hidden: true })
	const timeRow = h('div', { class: 'profile-meta-row', hidden: true })

	const openFull = () => {
		hideQuickCard()
		openProfile(key)
	}
	const headBtn = h(
		'button',
		{ type: 'button', class: 'profile-card-head', onclick: openFull },
		face,
		h('div', { class: 'profile-card-id' }, nameEl, handleEl, titleEl),
	)
	const actions = h('div', { class: 'profile-card-actions' })
	if (isOwn(key)) {
		actions.append(
			h(
				'button',
				{
					type: 'button',
					onclick: () => {
						hideQuickCard()
						openEditProfile()
					},
				},
				copy.editProfile,
			),
			h(
				'button',
				{
					type: 'button',
					onclick: () => {
						hideQuickCard()
						openStatusModal?.()
					},
				},
				copy.setStatus,
			),
		)
	}
	const fullLink = h(
		'button',
		{ type: 'button', class: 'link profile-card-more', onclick: openFull },
		copy.viewFullProfile,
	)

	const card = h(
		'div',
		{ class: 'profile-card', role: 'region', 'aria-label': copy.profile },
		headBtn,
		h('div', { class: 'profile-card-meta' }, statusRow, timeRow),
		actions.childNodes.length ? actions : null,
		h('div', { class: 'profile-card-foot' }, fullLink),
	)
	card.addEventListener('pointerenter', clearHideTimer)
	card.addEventListener('pointerleave', scheduleHideQuickCard)
	document.body.append(card)

	const dispose = scope(() => {
		bind(
			() => {
				const u = knownUser(key, fallback)
				return [
					u?.displayName ?? null,
					u?.photo ?? null,
					u?.username ?? fallback.username,
					shownStatus(u?.status),
					isFullProfile(u) ? u.title : null,
					isFullProfile(u) ? u.timezone : null,
					state.now,
					state.clock,
				] as const
			},
			() => {
				const u = knownUser(key, fallback)
				if (!u) return
				paintAvatar(face, u)
				const shown = nameOf(u)
				nameEl.textContent = shown
				handleEl.textContent = `@${u.username}`
				handleEl.hidden = shown === u.username
				const t = isFullProfile(u) ? u.title : null
				titleEl.textContent = t ?? ''
				titleEl.hidden = !t
				paintMetaRows(statusRow, timeRow, u, state.now, state.clock, false)
				positionPopover(card, trigger)
			},
		)
	})

	positionPopover(card, trigger)
	popover = { el: card, username: key, trigger, dispose }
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

// --- Mobile bottom-sheet quick card ---

function openMobileSheet(fallback: BasicUser) {
	const key = fallback.username.toLowerCase()
	if (key.startsWith('deleted-')) return
	loadProfile(key)

	const face = avatar('profile-card-avatar')
	const nameEl = h('div', { class: 'profile-card-name' })
	const handleEl = h('div', { class: 'profile-card-handle' })
	const titleEl = h('div', { class: 'profile-card-title' })
	const statusRow = h('div', { class: 'profile-meta-row', hidden: true })
	const timeRow = h('div', { class: 'profile-meta-row', hidden: true })

	const fullBtn = h(
		'button',
		{
			type: 'button',
			class: isOwn(key) ? '' : 'primary',
			onclick: () => {
				d.close()
				openProfile(key)
			},
		},
		copy.viewFullProfile,
	)
	const actions = h('div', { class: 'profile-sheet-actions' })
	if (isOwn(key)) {
		actions.append(
			h(
				'button',
				{
					type: 'button',
					class: 'primary',
					onclick: () => {
						d.close()
						openEditProfile()
					},
				},
				copy.editProfile,
			),
			h(
				'button',
				{
					type: 'button',
					onclick: () => {
						d.close()
						openStatusModal?.()
					},
				},
				copy.setStatus,
			),
		)
	}
	actions.append(fullBtn)

	const d = h(
		'dialog',
		{ class: 'profile-sheet', 'aria-label': copy.profile },
		h('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
		h('div', { class: 'profile-sheet-head' }, face, h('div', { class: 'profile-card-id' }, nameEl, handleEl, titleEl)),
		h('div', { class: 'profile-card-meta' }, statusRow, timeRow),
		actions,
	)

	const dispose = scope(() => {
		bind(
			() => {
				const u = knownUser(key, fallback)
				return [
					u?.displayName ?? null,
					u?.photo ?? null,
					u?.username ?? fallback.username,
					shownStatus(u?.status),
					isFullProfile(u) ? u.title : null,
					isFullProfile(u) ? u.timezone : null,
					state.now,
					state.clock,
				] as const
			},
			() => {
				const u = knownUser(key, fallback)
				if (!u) return
				paintAvatar(face, u)
				const shown = nameOf(u)
				nameEl.textContent = shown
				handleEl.textContent = `@${u.username}`
				handleEl.hidden = shown === u.username
				const t = isFullProfile(u) ? u.title : null
				titleEl.textContent = t ?? ''
				titleEl.hidden = !t
				paintMetaRows(statusRow, timeRow, u, state.now, state.clock, false)
			},
		)
	})

	d.addEventListener('click', (e) => {
		if (e.target === d) d.close()
	})
	d.addEventListener('close', () => {
		dispose()
		d.remove()
	})
	document.body.append(d)
	d.showModal()
	fullBtn.focus()
}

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
		if (isMobile()) openMobileSheet(u)
		else openProfile(u.username)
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

// --- Full right-hand Profile panel (full-screen on mobile) ---

export function profilePane(onSetStatus: () => void) {
	openStatusModal = onSetStatus
	const back = h(
		'button',
		{ type: 'button', class: 'back quiet', 'aria-label': copy.back, onclick: closeProfile },
		chevronLeftIcon(),
	)
	const close = h(
		'button',
		{
			type: 'button',
			class: 'quiet profile-close',
			'aria-label': copy.close,
			title: copy.close,
			onclick: closeProfile,
		},
		'×',
	)
	const body = h('div', { class: 'profile-body' })
	const pane = h(
		'aside',
		{ class: 'profile-pane', 'aria-label': copy.profile, hidden: true },
		h('header', { class: 'profile-head' }, back, h('h2', {}, copy.profile), close),
		body,
	)

	const face = avatar('profile-hero-avatar')
	const nameEl = h('h3', { class: 'profile-name' })
	const handleEl = h('p', { class: 'profile-handle' })
	const titleEl = h('p', { class: 'profile-title' })
	const statusRow = h('div', { class: 'profile-meta-row', hidden: true })
	const timeRow = h('div', { class: 'profile-meta-row', hidden: true })
	const ownActions = h(
		'div',
		{ class: 'profile-own-actions', hidden: true },
		h('button', { type: 'button', onclick: openEditProfile }, copy.editProfile),
		h('button', { type: 'button', onclick: onSetStatus }, copy.setStatus),
	)
	const aboutList = h('dl', { class: 'profile-fields' })
	const aboutSection = h('section', { class: 'profile-about', hidden: true }, h('h4', {}, copy.aboutSection), aboutList)
	const messageEl = h('p', { class: 'empty', hidden: true })
	const card = h(
		'div',
		{ class: 'profile-content' },
		h('div', { class: 'profile-hero' }, face, nameEl, handleEl, titleEl),
		h('div', { class: 'profile-meta' }, statusRow, timeRow),
		ownActions,
		aboutSection,
	)
	body.append(messageEl, card)

	bind(
		() => {
			const key = state.profile
			if (!key) return null
			const u = knownUser(key)
			const full = isFullProfile(u) ? u : null
			return [
				key,
				u?.username ?? '',
				u?.displayName ?? null,
				u?.photo ?? null,
				shownStatus(u?.status),
				full?.title ?? null,
				full?.timezone ?? null,
				full ? full.fields.map((f) => `${f.label}\x00${f.value}`).join('\x01') : null,
				state.profileErrors[key] ?? null,
				state.me?.username ?? null,
				state.now,
				state.clock,
			] as const
		},
		(v) => {
			pane.hidden = !v
			if (!v) return
			const [key, , , , , , , , err] = v
			const u = knownUser(key)
			if (!u) {
				card.hidden = true
				messageEl.hidden = false
				messageEl.textContent = err ? copy.profileNotFound : copy.loadingProfile
				return
			}
			card.hidden = false
			messageEl.hidden = true
			paintAvatar(face, u)
			const shown = nameOf(u)
			nameEl.textContent = shown
			handleEl.textContent = `@${u.username}`
			handleEl.hidden = shown === u.username
			const full = isFullProfile(u) ? u : null
			titleEl.textContent = full?.title ?? ''
			titleEl.hidden = !full?.title
			paintMetaRows(statusRow, timeRow, u, state.now, state.clock, true)
			ownActions.hidden = !isOwn(u.username)

			const fields = full?.fields ?? []
			aboutSection.hidden = fields.length === 0
			aboutList.replaceChildren(...fields.flatMap((f) => [h('dt', {}, f.label), h('dd', {}, f.value)]))
		},
	)

	document.addEventListener('keydown', (e) => {
		if (e.key !== 'Escape' || !state.profile) return
		if (popover || document.querySelector('dialog[open]') || state.editing) return
		if ((document.activeElement as HTMLElement | null)?.closest('.search-field, .composer, textarea, input')) return
		closeProfile()
	})

	return pane
}

// --- Edit Profile modal dialog ---

let tzListLoaded = false
function ensureTimezoneDatalist() {
	if (tzListLoaded) return
	tzListLoaded = true
	const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf
	if (!supported) return
	const list = h(
		'datalist',
		{ id: 'profile-timezones' },
		supported('timeZone').map((tz) => h('option', { value: tz })),
	)
	document.body.append(list)
}

export function openEditProfile() {
	const me = state.me
	if (!me) return
	ensureTimezoneDatalist()

	const displayName = field(
		copy.displayName,
		{ name: 'displayName', value: me.displayName ?? '', autocomplete: 'name' },
		displayNameProblem,
	)
	const title = field(
		copy.title,
		{ name: 'title', value: me.title ?? '', placeholder: copy.titlePlaceholder, autocomplete: 'organization-title' },
		titleProblem,
	)
	const timezone = field(
		copy.timezone,
		{ name: 'timezone', value: me.timezone ?? '', placeholder: copy.timezonePlaceholder, list: 'profile-timezones' },
		timezoneProblem,
	)
	const useMyTz = h(
		'button',
		{
			type: 'button',
			class: 'quiet',
			onclick: () => {
				const local = Intl.DateTimeFormat().resolvedOptions().timeZone
				if (!local) return
				timezone.input.value = local
				timezone.check()
			},
		},
		copy.useMyTimezone,
	)
	timezone.el.insertBefore(h('div', { class: 'tz-row' }, timezone.input, useMyTz), timezone.el.lastChild)

	type Row = { label: HTMLInputElement; value: HTMLInputElement; el: HTMLElement }
	const rows: Row[] = []
	const rowsList = h('div', { class: 'profile-fields-editor' })
	const fieldsError = h('div', { class: 'field-error', role: 'alert' })
	const addBtn = h('button', { type: 'button', onclick: () => addRow('', '', true) }, copy.addField)

	const syncAdd = () => {
		addBtn.hidden = rows.length >= maxProfileFields
	}
	const addRow = (l = '', v = '', focus = false) => {
		if (rows.length >= maxProfileFields) return
		const label = h('input', {
			type: 'text',
			value: l,
			placeholder: copy.fieldLabel,
			'aria-label': copy.fieldLabel,
		})
		const value = h('input', {
			type: 'text',
			value: v,
			placeholder: copy.fieldValue,
			'aria-label': copy.fieldValue,
		})
		const remove = h(
			'button',
			{
				type: 'button',
				class: 'quiet',
				'aria-label': copy.removeField,
				title: copy.removeField,
				onclick: () => {
					const i = rows.indexOf(row)
					if (i !== -1) rows.splice(i, 1)
					row.el.remove()
					fieldsError.textContent = ''
					syncAdd()
				},
			},
			'×',
		)
		const row: Row = {
			label,
			value,
			el: h('div', { class: 'profile-field-row' }, label, value, remove),
		}
		rows.push(row)
		rowsList.append(row.el)
		syncAdd()
		if (focus) label.focus()
	}

	for (const item of me.fields ?? []) addRow(item.label, item.value)
	const aboutEditor = h(
		'div',
		{ class: 'field' },
		h('label', {}, copy.aboutSection),
		rowsList,
		fieldsError,
		h('div', { class: 'actions' }, addBtn),
	)

	const cancel = h('button', { type: 'button', onclick: () => d.close() }, copy.cancel)
	const f = form(
		[displayName, title, timezone],
		h('button', { type: 'submit', class: 'primary' }, copy.save),
		async () => {
			fieldsError.textContent = ''
			const fields: ProfileField[] = []
			for (const r of rows) {
				const l = r.label.value.trim()
				const v = r.value.value.trim()
				if (!l && !v) continue
				const lp = profileFieldLabelProblem(l)
				if (lp) {
					fieldsError.textContent = lp
					r.label.focus()
					return
				}
				const vp = profileFieldValueProblem(v)
				if (vp) {
					fieldsError.textContent = vp
					r.value.focus()
					return
				}
				fields.push({ label: l, value: v })
			}
			await updateProfile({
				displayName: displayName.value(),
				title: title.value(),
				timezone: timezone.value(),
				fields,
			})
			toast(copy.profileSaved)
			d.close()
		},
		cancel,
	)
	f.insertBefore(aboutEditor, f.querySelector('.form-error'))
	const d = dialog(copy.editProfile, [f], displayName.input, 'dialog-profile')
	d.addEventListener('click', (e) => {
		if (e.target === d) d.close()
	})
}
