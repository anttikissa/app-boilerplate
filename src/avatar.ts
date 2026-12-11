// A round profile photo, or the user's initials on a color picked from the username when there is none.
// The iOS app picks the same color for the same username.
import { type User, nameOf } from '../shared/chat'
import { h } from './dom'

const colors = ['#c2410c', '#0f766e', '#7c3aed', '#be123c', '#1d4ed8', '#15803d', '#a21caf', '#0e7490']

// The same number for the same username on every client: a 31-based hash of its UTF-16 code units.
export function colorOf(username: string) {
	let n = 0
	for (let i = 0; i < username.length; i++) n = (n * 31 + username.charCodeAt(i)) >>> 0
	return colors[n % colors.length]!
}

// The first letters of the first two words of the shown name.
export const initials = (name: string) =>
	name
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((w) => [...w][0]!.toUpperCase())
		.join('')

export const avatar = (className = '') => h('span', { class: `avatar ${className}`.trim(), 'aria-hidden': 'true' })

// large shows the profile-size photo, for avatars bigger than the small photo covers.
export function paintAvatar(el: HTMLElement, u: User & { photoLarge?: string | null }, large = false) {
	const file = large ? (u.photoLarge ?? u.photo) : u.photo
	el.style.backgroundColor = file ? '' : colorOf(u.username)
	el.replaceChildren(file ? h('img', { src: `/files/${file}`, alt: '' }) : initials(nameOf(u)))
}
