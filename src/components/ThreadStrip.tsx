// Fit the newest participants beside the reply count and collapse the rest into +N.
import Icon from './Icon'
import { copy } from '../copy'
import { For, createSignal, onSettled } from 'solid-js'
import { nameOf } from '../../shared/chat'
import { state, openThreadRoute, threadOf } from '../state'
import Avatar from './Avatar'
import './ThreadStrip.css'
function relativeTime(iso: string, nowMs: number) {
	const diff = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 1000))
	if (diff < 60) return 'just now'
	const mins = Math.floor(diff / 60)
	if (mins < 60) return `${mins}m ago`
	const hrs = Math.floor(mins / 60)
	if (hrs < 24) return `${hrs}h ago`
	const days = Math.floor(hrs / 24)
	if (days < 7) return `${days}d ago`
	return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(iso))
}
export default function ThreadStrip(props: { id: string }) {
	let button!: HTMLButtonElement, count!: HTMLSpanElement
	const thread = () => state.messages[props.id]?.thread
	const unread = () => state.threadReads[props.id]?.unreadCount ?? thread()?.unreadCount ?? 0
	const people = () => thread()?.participants ?? []
	const [slots, setSlots] = createSignal(5)
	const shown = () => (people().length > slots() ? Math.max(1, slots() - 1) : people().length)
	const rest = () => people().length - shown()
	onSettled(() => {
		const observer = new ResizeObserver(() => {
			if (button.hidden) return
			const reserve = (count.offsetWidth || 66) + (matchMedia('(max-width: 48em)').matches ? 40 : 140)
			setSlots(Math.max(1, Math.floor(((button.clientWidth ? button.clientWidth - reserve : 140) + 4) / 26)))
		})
		observer.observe(button)
		observer.observe(count)
		return () => observer.disconnect()
	})
	function open() {
		const m = state.messages[props.id]
		if (m) openThreadRoute(m.channelId, m.id)
	}
	return (
		<button
			ref={button}
			type="button"
			class={['ThreadStrip', { 'is-open': threadOf(state.path) === props.id, 'has-unread': unread() > 0 }]}
			hidden={!thread()?.count}
			onClick={open}
		>
			<span class="avatars">
				<For each={people().slice(0, shown())}>{(u) => <Avatar user={u} title={nameOf(u)} />}</For>
				{rest() > 0 && (
					<span class="more" title={rest() + ' more'}>
						+{rest()}
					</span>
				)}
			</span>
			<span ref={count} class="count">
				{copy.replies(thread()?.count ?? 0)}
			</span>
			<span class="unread" hidden={!unread()}>
				{copy.unreadNew(unread())}
			</span>
			<span class="last">{thread() && copy.lastReply(relativeTime(thread()!.lastReplyAt, state.now))}</span>
			<Icon class="chev" paths={['M6 4.25 9.75 8 6 11.75']} size={14} />
		</button>
	)
}
