// Fit the newest participants beside the reply count and collapse the rest into +N.
import Icon from './Icon'
import { copy } from '../copy'
import { For, Show, createSignal, onSettled } from 'solid-js'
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
	let avatars!: HTMLSpanElement
	const message = () => state.messages[props.id]
	const thread = () => message()?.thread
	const count = () => thread()?.count ?? 0
	const startPrompt = () => {
		const m = message()
		return !count() && !!m && !m.kind && !m.deletedAt && !m.threadId && !!state.channels[m.channelId]?.repliesOnly
	}
	const unread = () => state.threadReads[props.id]?.unreadCount ?? thread()?.unreadCount ?? 0
	const people = () => thread()?.participants ?? []
	const [slots, setSlots] = createSignal(5)
	const shown = () => (people().length > slots() ? Math.max(0, slots() - 2) : people().length)
	const rest = () => people().length - shown()
	onSettled(() => {
		const observer = new ResizeObserver(([entry]) => {
			setSlots(Math.floor((entry.contentRect.width + 4) / 26))
		})
		observer.observe(avatars)
		return () => observer.disconnect()
	})
	function open() {
		const m = state.messages[props.id]
		if (m) openThreadRoute(m.channelId, m.id)
	}
	return (
		<button
			type="button"
			class={[
				'ThreadStrip',
				{ 'is-open': threadOf(state.path) === props.id, 'has-unread': unread() > 0, 'is-empty': startPrompt() },
			]}
			hidden={!count() && !startPrompt()}
			onClick={open}
		>
			<Show when={startPrompt()}>
				<Icon
					class="reply-icon"
					paths={[
						'M3 4.25A1.25 1.25 0 0 1 4.25 3h7.5A1.25 1.25 0 0 1 13 4.25v5.5A1.25 1.25 0 0 1 11.75 10H6.5L3 13V4.25Z',
					]}
					size={15}
				/>
			</Show>
			<span ref={avatars} class="avatars" hidden={!count()} style={`--people: ${people().length}`}>
				<For each={people().slice(0, shown())}>{(u) => <Avatar user={u} title={nameOf(u)} />}</For>
				{rest() > 0 && (
					<span class="more" title={rest() + ' more'}>
						+{rest()}
					</span>
				)}
			</span>
			<span class="count">{count() ? copy.replies(count()) : copy.replyInThread}</span>
			<span class="unread" hidden={!count() || !unread()}>
				{copy.unreadNew(unread())}
			</span>
			<span class="last" hidden={!count()}>
				{thread() && copy.lastReply(relativeTime(thread()!.lastReplyAt, state.now))}
			</span>
			<Icon class="chev" paths={['M6 4.25 9.75 8 6 11.75']} size={14} />
		</button>
	)
}
