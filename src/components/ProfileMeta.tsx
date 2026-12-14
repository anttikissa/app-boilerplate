// The status and local-time rows shared by the profile pane and the hover quick card.
import type { Profile, User } from '../../shared/chat'
import { copy } from '../copy'
import { isFullProfile } from '../lib/profile'
import { type Clock, shownStatus, state } from '../state'
import './ProfileMeta.css'

function localTime(timezone: string | null | undefined, clock: Clock) {
	if (!timezone) return null
	try {
		const formatted = new Intl.DateTimeFormat(undefined, {
			hour: 'numeric',
			minute: '2-digit',
			hour12: clock === 'auto' ? undefined : clock === '12',
			timeZone: timezone,
		}).format(new Date(state.now))
		return copy.localTime(formatted)
	} catch {
		return null
	}
}

function statusTime(iso: string, clock: Clock) {
	const d = new Date(iso)
	const today = d.toDateString() === new Date().toDateString()
	return new Intl.DateTimeFormat(undefined, {
		hour: 'numeric',
		minute: '2-digit',
		...(today ? {} : { month: 'short', day: 'numeric' }),
		hour12: clock === 'auto' ? undefined : clock === '12',
	}).format(d)
}

// expiry adds when the status ends; the quick card leaves it out.
export default function ProfileMeta(props: { user: User | Profile; expiry?: boolean }) {
	const status = () => shownStatus(props.user.status)
	const local = () => (isFullProfile(props.user) ? localTime(props.user.timezone, state.clock) : null)
	return (
		<>
			{(status() || local()) && (
				<div class="ProfileMeta">
					{status() && (
						<div class="row">
							<span class="emoji" aria-hidden="true">
								{status()!.emoji ?? '💬'}
							</span>
							<span class="text">
								{status()!.text}
								{props.expiry && status()!.expiresAt && (
									<span class="until">{` · ${copy.statusUntil(statusTime(status()!.expiresAt!, state.clock))}`}</span>
								)}
							</span>
						</div>
					)}
					{local() && (
						<div class="row">
							<svg
								viewBox="0 0 16 16"
								width="15"
								height="15"
								fill="none"
								stroke="currentColor"
								stroke-width="1.5"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
							>
								<circle cx="8" cy="8" r="6" />
								<path d="M8 4.75V8l2.25 1.5" />
							</svg>
							<span>{local()}</span>
						</div>
					)}
				</div>
			)}
		</>
	)
}
