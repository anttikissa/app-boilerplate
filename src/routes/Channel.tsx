// Keep the channel header, timeline and composer together while hidden.
import './Channel.css'
import { openAuthModal } from './Auth'
import { copy } from '../copy'
import { toast } from '../components/Toast'
import { onHeaderTopTap } from '../lib/dom'
import { canPostChannel, join, state } from '../state'
import { ChannelHeader } from '../components/ChannelHeader'
import { Timeline } from '../components/Timeline'
import { Composer } from '../components/Composer'
export function channelView(id: string) {
	const header = ChannelHeader({ id })
	const view = Timeline({ id })
	onHeaderTopTap(header, view.top)
	const channel = () => state.channels[id]
	const guestPrompt = () => {
		const ch = channel()
		const name = ch?.name ?? ''
		return ch?.repliesOnly ? copy.guestRepliesOnlyChannel(name) : copy.guestJoinChannel(name)
	}
	const el = (
		<section class="Channel channel">
			{header}
			{view.timeline}
			{!state.me ? (
				<div class="join guest-bar">
					<p>{guestPrompt()}</p>
					<div class="join-actions">
						<button type="button" onClick={() => openAuthModal(false, copy.guestLogInReason)}>
							{copy.logIn}
						</button>
						<button type="button" class="primary" onClick={() => openAuthModal(true, guestPrompt())}>
							{copy.signUp}
						</button>
					</div>
				</div>
			) : (
				<>
					<div class="join" hidden={!!channel()?.joined || !!channel()?.mirror}>
						<div class="join-copy">
							<p class="join-title">{copy.previewing(channel()?.name ?? '')}</p>
							<p>{channel()?.repliesOnly && !channel()?.owner ? copy.joinToReply : copy.joinToParticipate}</p>
						</div>
						<button type="button" class="primary" onClick={() => join(id).catch((e) => toast(e.message))}>
							{copy.join}
						</button>
					</div>
					<div class="replies-only-bar" hidden={!channel()?.joined || !!channel()?.readOnly || canPostChannel(id)}>
						<p>{copy.repliesOnlyNotice}</p>
					</div>
					<Composer channelId={id} />
				</>
			)}
		</section>
	) as HTMLElement
	return { el, stick: view.stick, enterView: view.enterView, leaveView: view.leaveView }
}
