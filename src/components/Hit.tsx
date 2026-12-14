// One row in a list of found messages or activity: the author's avatar beside a meta line and a text.
import type { JSX } from '@solidjs/web'
import type { User } from '../../shared/chat'
import Avatar from './Avatar'
import './Hit.css'

// Shows an excerpt with its matches marked: the server sends plain and matched parts in turn.
export const marked = (excerpt: string[]) => excerpt.map((part, i) => (i % 2 ? <mark>{part}</mark> : part))

export default function Hit(props: {
	author: User
	class?: JSX.ClassValue
	key?: string
	meta: JSX.Element
	text: JSX.Element
	// A line under the text that names where the message is.
	channel?: string
	onClick: () => void
}) {
	return (
		<button type="button" class={['Hit', props.class]} data-key={props.key} onClick={props.onClick}>
			<Avatar user={props.author} />
			<div class="body">
				<div class="meta">{props.meta}</div>
				<p class="text">{props.text}</p>
				{props.channel && <span class="where">{props.channel}</span>}
			</div>
		</button>
	)
}
