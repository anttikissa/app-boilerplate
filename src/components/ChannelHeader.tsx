// Show membership actions and the pin count for the open channel.
import './ChannelHeader.css'
import { channelNameProblem, usernameProblem } from '../../shared/rules'
import { copy } from '../copy'
import { dialog } from './Dialog'
import { toast } from './Toast'
import { field, form } from './Form'
import { addMember, leave, renameChannel, state } from '../state'
import BackIcon from './BackIcon'
import SearchButton from './SearchButton'
import { openPins } from './Pins'
import { lockIcon, pinIcon } from '../lib/icons'
// "#name", or a lock and the name for a private channel.
export const channelTitle = (name: string, isPrivate: boolean) => (isPrivate ? [lockIcon(), name] : [`#${name}`])
function openAddMember(id: string) {
	const username = field(
		copy.username,
		{ name: 'username', autocapitalize: 'none', autocomplete: 'off', spellcheck: false },
		usernameProblem,
	)
	const cancel = (<button type="button">{copy.cancel}</button>) as HTMLButtonElement
	const d = dialog(
		copy.addPeople,
		[
			form(
				[username],
				(
					<button type="submit" class="primary">
						{copy.add}
					</button>
				) as HTMLButtonElement,
				async () => {
					await addMember(id, username.value())
					d.close()
				},
				cancel,
			),
		],
		username.input,
	)
	cancel.addEventListener('click', () => d.close())
}

function openRenameChannel(id: string) {
	const name = field(copy.channelName, { name: 'name', value: state.channels[id]?.name ?? '' }, (v) =>
		channelNameProblem(v),
	)
	const cancel = (<button type="button">{copy.cancel}</button>) as HTMLButtonElement
	const d = dialog(
		copy.renameChannelTitle,
		[
			form(
				[name],
				(
					<button type="submit" class="primary">
						{copy.save}
					</button>
				) as HTMLButtonElement,
				async () => {
					await renameChannel(id, name.value())
					d.close()
				},
				cancel,
			),
		],
		name.input,
	)
	cancel.addEventListener('click', () => d.close())
}

export function ChannelHeader(props: { id: string }) {
	const channel = () => state.channels[props.id]
	const count = () => channel()?.pinCount ?? 0
	return (
		<header class="ChannelHeader">
			<a href="/" class="back" aria-label={copy.backToChannels}>
				<BackIcon />
			</a>
			<h1>{channelTitle(channel()?.name ?? '', !!channel()?.private)}</h1>
			<button
				type="button"
				class="quiet pins-button"
				hidden={!count()}
				title={copy.pinnedCount(count())}
				aria-label={copy.pinnedCount(count())}
				onClick={() => openPins(props.id)}
			>
				{pinIcon()}
				<span>{count()}</span>
			</button>
			{!state.me && <span class="meta">{copy.members(channel()?.memberCount ?? 0)}</span>}
			<div class="header-actions" hidden={!!state.me && !channel()?.joined}>
				{state.me ? (
					<>
						<button
							type="button"
							class="quiet"
							hidden={!!channel()?.mirror}
							onClick={() => openRenameChannel(props.id)}
						>
							{copy.renameChannel}
						</button>
						<button
							type="button"
							class="quiet"
							hidden={!channel()?.private || !!channel()?.mirror}
							onClick={() => openAddMember(props.id)}
						>
							{copy.addPeople}
						</button>
						<button
							type="button"
							class="quiet"
							hidden={!!channel()?.mirror}
							onClick={() => leave(props.id).catch((e) => toast(e.message))}
						>
							{copy.leave}
						</button>
					</>
				) : (
					<span class="meta guest-tag">{copy.readingAsGuest}</span>
				)}
				<SearchButton />
			</div>
		</header>
	) as HTMLElement
}
