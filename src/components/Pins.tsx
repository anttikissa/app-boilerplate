// Browse pinned messages and jump to their channel positions.
import './Pins.css'
import type { Message } from '../../shared/chat'
import { nameOf, summaryOf } from '../../shared/chat'
import { createEffect, createRoot } from 'solid-js'
import { copy } from '../copy'

import { dialog } from './Dialog'
import { toast } from './Toast'
import { getPins, openThreadRoute, showMessage, state, unpinMessage } from '../state'
import { time } from '../lib/time'
export function openPins(channelId: string) {
	const close = (
		<button type="button" onClick={() => d.close()}>
			{copy.close}
		</button>
	) as HTMLButtonElement
	const body = (
		<div class="pins-body">
			<p class="empty">{copy.loadingPins}</p>
		</div>
	) as HTMLDivElement
	const d = dialog(
		copy.pinnedMessages,
		[body, (<div class="dialog-actions">{close}</div>) as HTMLDivElement],
		close,
		'Pins dialog-pins',
	)
	d.addEventListener('click', (e) => {
		if (e.target === d) d.close()
	})
	const canUnpin = () => !!(state.me && state.channels[channelId]?.joined)
	let items: Message[] = []
	const render = () => {
		if (!items.length) return body.replaceChildren((<p class="empty">{copy.noPins}</p>) as HTMLParagraphElement)
		body.replaceChildren(
			(
				<ul class="pins-list">
					{items.map((m) => {
						const jump = (
							<button
								type="button"
								class="pin-jump"
								onClick={() => {
									d.close()
									if (m.threadId) {
										openThreadRoute(channelId, m.threadId).then(() => showMessage(channelId, m.id, m.threadId))
									} else {
										showMessage(channelId, m.id)
									}
								}}
							>
								<div class="pin-meta">
									<span class="nick">{nameOf(m.author)}</span>
									<time datetime={m.createdAt}>{time(m.createdAt, state.clock)}</time>
									{m.pinned && <span>{`· ${copy.pinnedBy(nameOf(m.pinned.by))}`}</span>}
								</div>
								<p class="pin-excerpt">{summaryOf(m)}</p>
							</button>
						)
						const unpin = canUnpin() ? (
							<button
								type="button"
								class="quiet pin-unpin"
								onClick={async (e: MouseEvent) => {
									const btn = e.currentTarget as HTMLButtonElement
									btn.disabled = true
									try {
										await unpinMessage(m.id)
										items = items.filter((x) => x.id !== m.id)
										render()
									} catch (err) {
										toast((err as Error).message)
										btn.disabled = false
									}
								}}
							>
								{copy.unpin}
							</button>
						) : null
						return (
							<li class="pin-item">
								{jump}
								{unpin}
							</li>
						)
					})}
				</ul>
			) as HTMLUListElement,
		)
	}
	// Only the latest request may show its answer.
	let request = 0
	const load = (n = ++request) =>
		getPins(channelId).then(
			(list) => {
				if (n !== request) return
				items = list
				if (d.open) render()
			},
			(e) => {
				if (n !== request) return
				toast((e as Error).message)
				d.close()
			},
		)
	void load()
	// A rename rewrites mentions on the server, so reload.
	d.addEventListener(
		'close',
		createRoot((dispose) => {
			createEffect(
				() => state.renames,
				(r) => {
					if (r) void load()
				},
			)
			return dispose
		}),
	)
}
