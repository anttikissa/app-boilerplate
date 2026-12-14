// A round profile photo, or the user's initials on a color picked from the username when there is none.
// The iOS app picks the same color for the same username.
import { type User, nameOf } from '../../shared/chat'
import './Avatar.css'

const colors = ['#c2410c', '#0f766e', '#7c3aed', '#be123c', '#1d4ed8', '#15803d', '#a21caf', '#0e7490']

// The same number for the same username on every client: a 31-based hash of its UTF-16 code units.
export function colorOf(username: string) {
	let n = 0
	for (let i = 0; i < username.length; i++) n = (n * 31 + username.charCodeAt(i)) >>> 0
	return colors[n % colors.length]!
}

// The first letters of the first two words of the shown name.
const initials = (name: string) =>
	name
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((w) => [...w][0]!.toUpperCase())
		.join('')

// large shows the profile-size photo, for avatars bigger than the small photo covers.
export default function Avatar(props: {
	user: User & { photoLarge?: string | null }
	large?: boolean
	class?: string
	title?: string
}) {
	const file = () => (props.large ? (props.user.photoLarge ?? props.user.photo) : props.user.photo)
	return (
		<span
			class={['Avatar', props.class]}
			aria-hidden="true"
			title={props.title}
			style={{ 'background-color': file() ? undefined : colorOf(props.user.username) }}
		>
			{file() ? <img src={`/files/${file()}`} alt="" /> : initials(nameOf(props.user))}
		</span>
	)
}
