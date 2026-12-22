// Show membership actions and the pin count for the open channel.
import './ChannelHeader.css'
import { channelNameProblem, usernameProblem } from '../../shared/rules'
import { copy } from '../copy'
import { createSignal, Show, untrack } from 'solid-js'
import Dialog from './Dialog'
import { toast } from './Toast'
import { field, form } from './Form'
import { addMember, canManageChannel, leave, state, updateChannel } from '../state'
import BackIcon from './BackIcon'
import SearchButton from './SearchButton'
import Pins from './Pins'
import { lockIcon, pinIcon } from '../lib/icons'
// "#name", or a lock and the name for a private channel.
export const channelTitle = (name: string, isPrivate: boolean) => (isPrivate ? [lockIcon(), name] : [`#${name}`])
function AddMember(props: { id: string; onClose: () => void }) {
	const username = field(
		copy.username,
		{ name: 'username', autocapitalize: 'none', autocomplete: 'off', spellcheck: false, autofocus: true },
		usernameProblem,
	)
	return (
		<Dialog onClose={props.onClose}>
			<h2>{copy.addPeople}</h2>
			{form(
				[username],
				(
					<button type="submit" class="primary">
						{copy.add}
					</button>
				) as HTMLButtonElement,
				async () => {
					await addMember(props.id, username.value())
					props.onClose()
				},
				(
					<button type="button" onClick={props.onClose}>
						{copy.cancel}
					</button>
				) as HTMLButtonElement,
			)}
		</Dialog>
	)
}

function EditChannel(props: { id: string; onClose: () => void }) {
	const initial = untrack(() => state.channels[props.id])
	const isOwner = !!initial?.owner
	const name = field(
		copy.channelName,
		{ name: 'name', value: initial?.name ?? '', autofocus: true },
		channelNameProblem,
	)
	const isRepliesOnly = isOwner
		? ((<input type="checkbox" checked={!!initial?.repliesOnly} />) as HTMLInputElement)
		: null
	const f = form(
		[name],
		(
			<button type="submit" class="primary">
				{copy.save}
			</button>
		) as HTMLButtonElement,
		async () => {
			await updateChannel(props.id, {
				name: name.value(),
				...(isRepliesOnly ? { repliesOnly: isRepliesOnly.checked } : {}),
			})
			props.onClose()
		},
		(
			<button type="button" onClick={props.onClose}>
				{copy.cancel}
			</button>
		) as HTMLButtonElement,
	)
	if (isRepliesOnly) {
		f.insertBefore(
			(
				<label class="checkbox">
					{isRepliesOnly}
					<span>{copy.repliesOnlyChannel}</span>
				</label>
			) as HTMLLabelElement,
			f.querySelector('.form-error'),
		)
	}
	return (
		<Dialog onClose={props.onClose}>
			<h2>{isOwner ? copy.editChannelTitle : copy.renameChannelTitle}</h2>
			{f}
		</Dialog>
	)
}

export function ChannelHeader(props: { id: string }) {
	const channel = () => state.channels[props.id]
	const count = () => channel()?.pinCount ?? 0
	const [open, setOpen] = createSignal<'pins' | 'rename' | 'add'>()
	const shut = () => setOpen()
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
				onClick={() => setOpen('pins')}
			>
				{pinIcon()}
				<span>{count()}</span>
			</button>
			{!state.me && <span class="meta">{copy.members(channel()?.memberCount ?? 0)}</span>}
			<div class="header-actions" hidden={!!state.me && !channel()?.joined}>
				{state.me ? (
					<>
						<button type="button" class="quiet" hidden={!canManageChannel(props.id)} onClick={() => setOpen('rename')}>
							{channel()?.owner ? copy.editChannel : copy.renameChannel}
						</button>
						<button
							type="button"
							class="quiet"
							hidden={!channel()?.private || !canManageChannel(props.id)}
							onClick={() => setOpen('add')}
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
			<Show when={open() === 'pins'}>
				<Pins channelId={props.id} onClose={shut} />
			</Show>
			<Show when={open() === 'rename'}>
				<EditChannel id={props.id} onClose={shut} />
			</Show>
			<Show when={open() === 'add'}>
				<AddMember id={props.id} onClose={shut} />
			</Show>
		</header>
	) as HTMLElement
}
