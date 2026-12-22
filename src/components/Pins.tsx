// Browse pinned messages and jump to their channel positions.
import './Pins.css'
import type { Message } from '../../shared/chat'
import { nameOf, summaryOf } from '../../shared/chat'
import { createEffect, createSignal, For, Show } from 'solid-js'
import { copy } from '../copy'
import Dialog from './Dialog'
import { toast } from './Toast'
import { canManageChannel, getPins, openThreadRoute, showMessage, state, unpinMessage } from '../state'
import { time } from '../lib/time'

export default function Pins(props: { channelId: string; onClose: () => void }) {
	const [items, setItems] = createSignal<Message[]>()
	const canUnpin = () => !!(state.me && state.channels[props.channelId]?.joined && canManageChannel(props.channelId))
	// Only the latest request may show its answer.
	let request = 0
	const load = (n = ++request) =>
		getPins(props.channelId).then(
			(list) => n === request && setItems(list),
			(e) => {
				if (n !== request) return
				toast((e as Error).message)
				props.onClose()
			},
		)
	// A rename rewrites mentions on the server, so reload.
	createEffect(
		() => state.renames,
		() => void load(),
	)
	const jump = (m: Message) => {
		props.onClose()
		if (m.threadId) {
			openThreadRoute(props.channelId, m.threadId).then(() => showMessage(props.channelId, m.id, m.threadId))
		} else {
			showMessage(props.channelId, m.id)
		}
	}
	const unpin = async (m: Message, btn: HTMLButtonElement) => {
		btn.disabled = true
		try {
			await unpinMessage(m.id)
			setItems((list) => list?.filter((x) => x.id !== m.id))
		} catch (err) {
			toast((err as Error).message)
			btn.disabled = false
		}
	}
	return (
		<Dialog onClose={props.onClose} class="Pins dialog-pins">
			<h2>{copy.pinnedMessages}</h2>
			<div class="pins-body">
				<Show when={items()} fallback={<p class="empty">{copy.loadingPins}</p>}>
					{(list) => (
						<Show when={list().length} fallback={<p class="empty">{copy.noPins}</p>}>
							<ul class="pins-list">
								<For each={list()}>
									{(m) => (
										<li class="pin-item">
											<button type="button" class="pin-jump" onClick={() => jump(m)}>
												<div class="pin-meta">
													<span class="nick">{nameOf(m.author)}</span>
													<time datetime={m.createdAt}>{time(m.createdAt, state.clock)}</time>
													{m.pinned && <span>{`· ${copy.pinnedBy(nameOf(m.pinned.by))}`}</span>}
												</div>
												<p class="pin-excerpt">{summaryOf(m)}</p>
											</button>
											<Show when={canUnpin()}>
												<button type="button" class="quiet pin-unpin" onClick={(e) => unpin(m, e.currentTarget)}>
													{copy.unpin}
												</button>
											</Show>
										</li>
									)}
								</For>
							</ul>
						</Show>
					)}
				</Show>
			</div>
			<div class="dialog-actions">
				<button type="button" autofocus={true} onClick={props.onClose}>
					{copy.close}
				</button>
			</div>
		</Dialog>
	)
}
