// User profiles on the web: shared lookups, the profile trigger on names and avatars with its desktop
// hover quick card, and the modal Edit Profile form.
import { render } from '@solidjs/web'
import { type Profile, type ProfileField, type User } from '../../shared/chat'
import {
	displayNameProblem,
	maxProfileFields,
	profileFieldLabelProblem,
	profileFieldValueProblem,
	timezoneProblem,
	titleProblem,
} from '../../shared/rules'
import ProfileCard from '../components/ProfileCard'
import { copy } from '../copy'
import { dialog, h, toast } from '../dom'
import { field, form } from '../form'
import { loadProfile, openProfile, state, updateProfile } from '../state'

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
