// Jump to the newest messages and show how many remain unread.
import Icon from './Icon'
import { copy } from '../copy'
import { state } from '../state'
import './JumpLatest.css'
export default function JumpLatest(props: { channel?: string }) {
	const count = () => {
		const ch = props.channel && state.channels[props.channel]
		return state.me && ch && ch.joined ? ch.unreadCount : 0
	}
	return (
		<button type="button" class="JumpLatest" aria-label={copy.jumpToLatest} title={copy.jumpToLatest} hidden>
			<Icon paths={['M8 3.25v9.5', 'M4.25 9 8 12.75 11.75 9']} size={20} />
			{props.channel && <span class="count">{count() || ''}</span>}
		</button>
	)
}
