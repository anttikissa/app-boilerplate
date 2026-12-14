// Link a broadcast reply to its original thread.
import Icon from './Icon'
import { copy } from '../copy'
import { state, openThreadRoute, showMessage } from '../state'
import './BroadcastBanner.css'
export default function BroadcastBanner(props: { id: string }) {
	const message = () => state.messages[props.id]
	const excerpt = () => {
		const m = message()
		return m?.threadId && m.alsoSend && m.threadParent ? m.threadParent.excerpt || copy.messageDeleted : null
	}
	function open() {
		const m = message()
		if (m?.threadId) openThreadRoute(m.channelId, m.threadId).then(() => showMessage(m.channelId, m.id, m.threadId))
	}
	return (
		<button type="button" class="BroadcastBanner" hidden={!excerpt()} onClick={open}>
			<Icon paths={['M6.25 4.25 3 7.5l3.25 3.25', 'M3.5 7.5H9.5a3.5 3.5 0 0 1 3.5 3.5v1']} size={13} />
			<span class="prefix">{copy.repliedToThread}</span>
			<span class="excerpt">{excerpt()}</span>
		</button>
	)
}
