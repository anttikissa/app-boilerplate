// Offer a reload when a new build is available.
import './UpdatePill.css'
import { api } from '../api'
import { createSignal, For, Show } from 'solid-js'
import { copy } from '../copy'
import Dialog from './Dialog'
import { toast } from './Toast'
import { buildVersion, setState, state } from '../state'
import { time } from '../lib/time'
// ( Update app | What's new? | X ) when the server runs a newer version than this page.
export function UpdatePill() {
	return (
		<div
			class="UpdatePill pill update"
			hidden={state.serverVersion === buildVersion || state.updateHidden}
			role="status"
		>
			<button type="button" class="pill-primary" onClick={() => location.reload()}>
				{copy.updateApp}
			</button>
			<button type="button" onClick={showChangelog}>
				{copy.whatsNew}
			</button>
			<button
				type="button"
				class="pill-close"
				aria-label={copy.close}
				onClick={() => {
					setState((s) => void (s.updateHidden = true))
					toast(copy.updateLater)
				}}
			>
				×
			</button>
		</div>
	)
}
type Changelog = {
	version: string
	current: string | null
	commits: { hash: string; date: string; subject: string; isNew: boolean; isCurrent: boolean }[]
}
const [changelog, setChangelog] = createSignal<Changelog>()

export async function showChangelog() {
	setChangelog(await api<Changelog>('GET', `/api/changelog?since=${encodeURIComponent(buildVersion)}`))
}

// The changelog while it is open; the app shell renders this once.
export function ChangelogDialog() {
	return (
		<Show when={changelog()}>
			{(data) => {
				const hasUpdate = () => data().version !== buildVersion
				const newCount = () => data().commits.filter((c) => c.isNew).length
				const close = () => setChangelog()
				return (
					<Dialog onClose={close} class="Changelog dialog-changelog">
						<h2>{copy.changelog}</h2>
						<p class="changelog-summary">
							{`${copy.changelogRunning} `}
							<code class="version-tag">{buildVersion}</code>
							{hasUpdate()
								? [
										` · ${copy.changelogLatest} `,
										<code class="version-tag is-new">{data().version}</code>,
										newCount() > 0 ? ` · ${copy.changelogSummaryUpdate(newCount())}` : '',
									]
								: ` · ${copy.changelogSummaryUpToDate}`}
						</p>
						<ul class="changelog">
							<For each={data().commits}>
								{(c) => (
									<li class={['changelog-item', { 'is-new': c.isNew, 'is-current': c.isCurrent }]}>
										<div class="changelog-meta">
											<code class="changelog-hash">{c.hash}</code>
											{c.date && <time datetime={c.date}>{time(c.date, state.clock)}</time>}
											{c.isNew && <span class="changelog-badge is-new">{copy.changelogNew}</span>}
											{c.isCurrent && <span class="changelog-badge is-current">{copy.changelogCurrent}</span>}
										</div>
										<p class="changelog-subject">{c.subject}</p>
									</li>
								)}
							</For>
						</ul>
						<div class="dialog-actions">
							<button type="button" onClick={close} autofocus={!hasUpdate()}>
								{copy.close}
							</button>
							<Show when={hasUpdate()}>
								<button type="button" class="primary" autofocus={true} onClick={() => location.reload()}>
									{copy.updateApp}
								</button>
							</Show>
						</div>
					</Dialog>
				)
			}}
		</Show>
	)
}
