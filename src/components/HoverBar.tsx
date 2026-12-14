// Provide message actions without opening the full menu.
import Icon from './Icon'
import { copy } from '../copy'
import type { Message } from '../../shared/chat'
import { state } from '../state'
import './HoverBar.css'
const quickEmojis = ['👍', '🔥', '👀']
export default function HoverBar(props: {
	id: string
	inThread: boolean
	onReact: (m: Message, emoji: string) => void
	onPickReact: (m: Message, btn: HTMLElement) => void
	onReply: (m: Message) => void
	onMarkUnread: (m: Message) => void
	onMore: (m: Message, btn: HTMLElement) => void
}) {
	const message = () => state.messages[props.id]
	const hidden = () => {
		const m = message()
		return (
			!m ||
			!!m.deletedAt ||
			!!m.kind ||
			state.editing === props.id ||
			(!!state.me && !state.channels[m.channelId]?.joined)
		)
	}
	const readOnly = () => !!state.channels[message()?.channelId ?? '']?.readOnly
	function action(run: (m: Message, btn: HTMLElement) => void) {
		return (e: MouseEvent) => {
			e.stopPropagation()
			const m = message()
			if (m) run(m, e.currentTarget as HTMLElement)
		}
	}
	return (
		<div class="HoverBar" role="toolbar" aria-label={copy.moreActions} hidden={hidden()}>
			{quickEmojis.map((emoji) => (
				<button
					type="button"
					class="action"
					hidden={readOnly()}
					title={emoji}
					aria-label={copy.react + ' ' + emoji}
					onClick={action((m) => props.onReact(m, emoji))}
				>
					{emoji}
				</button>
			))}
			<button
				type="button"
				class="action"
				hidden={readOnly()}
				title={copy.moreReactions}
				aria-label={copy.moreReactions}
				onClick={action(props.onPickReact)}
			>
				<Icon
					paths={[
						'M13.5 8.2A5.5 5.5 0 1 1 7.8 2.5',
						'M5.75 9.5a2.75 2.75 0 0 0 4.5 0',
						'M6.1 6.6h.01',
						'M9.9 6.6h.01',
						'M12.25 2v3.5',
						'M10.5 3.75H14',
					]}
					size={15}
				/>
			</button>
			{!props.inThread && (
				<>
					<span class="sep" aria-hidden="true" hidden={readOnly()} />
					<button type="button" class="action reply" title={copy.replyInThread} onClick={action(props.onReply)}>
						<Icon
							paths={[
								'M3 4.25A1.25 1.25 0 0 1 4.25 3h7.5A1.25 1.25 0 0 1 13 4.25v5.5A1.25 1.25 0 0 1 11.75 10H6.5L3 13V4.25Z',
							]}
							size={15}
						/>
						<span>{copy.reply}</span>
					</button>
				</>
			)}
			<span class="sep" aria-hidden="true" />
			{state.me && (
				<button
					type="button"
					class="action mark-unread"
					title={copy.markAsUnread}
					aria-label={copy.markAsUnread}
					onClick={action(props.onMarkUnread)}
				>
					<Icon
						paths={[
							'M2.75 4.25h10.5a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1v-6.5a1 1 0 0 1 1-1Z',
							'M2.5 5.25 8 9l5.5-3.75',
						]}
						size={15}
					/>
				</button>
			)}
			<button
				type="button"
				class="action"
				title={copy.moreActions}
				aria-label={copy.moreActions}
				onClick={action(props.onMore)}
			>
				<svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true">
					{[3.5, 8, 12.5].map((cx) => (
						<circle cx={cx} cy="8" r="1.25" />
					))}
				</svg>
			</button>
		</div>
	)
}
