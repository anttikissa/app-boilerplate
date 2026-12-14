// The desktop hover quick card for a user: photo, name, status and a link to the full profile.
import { createEffect } from 'solid-js'
import { nameOf } from '../../shared/chat'
import { copy } from '../copy'
import { type BasicUser, hideQuickCard, isFullProfile, isOwn, knownUser, openStatus } from '../lib/profile'
import { openProfile, shownStatus, state } from '../state'
import { openEditProfile } from './EditProfile'
import Avatar from './Avatar'
import ProfileMeta from './ProfileMeta'
import './ProfileCard.css'

// Places the card clear of the hovered message's text: above, below or beside it.
function place(card: HTMLElement, anchor: HTMLElement) {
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

export default function ProfileCard(props: {
	username: string
	fallback: BasicUser
	trigger: HTMLElement
	onEnter: () => void
	onLeave: () => void
}) {
	let card!: HTMLDivElement
	const user = () => knownUser(props.username, props.fallback)!
	const title = () => {
		const u = user()
		return isFullProfile(u) ? u.title : null
	}
	const openFull = () => {
		hideQuickCard()
		openProfile(props.username)
	}
	createEffect(
		() => {
			const u = user()
			return [
				nameOf(u),
				u.photo,
				shownStatus(u.status),
				title(),
				isFullProfile(u) && u.timezone,
				state.now,
				state.clock,
			]
		},
		() => place(card, props.trigger),
	)
	return (
		<div
			ref={card}
			class="ProfileCard"
			role="region"
			aria-label={copy.profile}
			onPointerEnter={props.onEnter}
			onPointerLeave={props.onLeave}
		>
			<button type="button" class="head" onClick={openFull}>
				<Avatar user={user()} />
				<div class="id">
					<div class="name">{nameOf(user())}</div>
					{nameOf(user()) !== user().username && <div class="handle">@{user().username}</div>}
					{title() && <div class="title">{title()}</div>}
				</div>
			</button>
			<ProfileMeta user={user()} />
			{isOwn(props.username) && (
				<div class="actions">
					<button
						type="button"
						onClick={() => {
							hideQuickCard()
							openEditProfile()
						}}
					>
						{copy.editProfile}
					</button>
					<button
						type="button"
						onClick={() => {
							hideQuickCard()
							openStatus()
						}}
					>
						{copy.setStatus}
					</button>
				</div>
			)}
			<div class="foot">
				<button type="button" class="link" onClick={openFull}>
					{copy.viewFullProfile}
				</button>
			</div>
		</div>
	)
}
