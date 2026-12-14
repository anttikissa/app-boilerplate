// Offer a reload when a new build is available.
import './UpdatePill.css'
import { api } from '../api'
import { createEffect, createRoot } from 'solid-js'
import { copy } from '../copy'
import { dialog } from './Dialog'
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
const changelogTime = (iso: string) => {
	const t = (<time datetime={iso} />) as HTMLTimeElement
	createEffect(
		() => state.clock,
		(clock) => void (t.textContent = time(iso, clock)),
	)
	return t
}

export async function showChangelog() {
	const data = await api<{
		version: string
		current: string | null
		commits: { hash: string; date: string; subject: string; isNew: boolean; isCurrent: boolean }[]
	}>('GET', `/api/changelog?since=${encodeURIComponent(buildVersion)}`)
	const hasUpdate = data.version !== buildVersion
	const newCount = data.commits.filter((c) => c.isNew).length
	const summary = (
		<p class="changelog-summary">
			{`${copy.changelogRunning} `}
			<code class="version-tag">{buildVersion}</code>
			{hasUpdate
				? [
						` · ${copy.changelogLatest} `,
						<code class="version-tag is-new">{data.version}</code>,
						newCount > 0 ? ` · ${copy.changelogSummaryUpdate(newCount)}` : '',
					]
				: ` · ${copy.changelogSummaryUpToDate}`}
		</p>
	) as HTMLParagraphElement
	const close = (
		<button type="button" onClick={() => d.close()}>
			{copy.close}
		</button>
	) as HTMLButtonElement
	const updateBtn = hasUpdate
		? ((
				<button type="button" class="primary" onClick={() => location.reload()}>
					{copy.updateApp}
				</button>
			) as HTMLButtonElement)
		: null
	let items: HTMLElement
	const dispose = createRoot((dispose) => {
		items = (
			<ul class="changelog">
				{data.commits.map((c) => (
					<li class={`changelog-item${c.isNew ? ' is-new' : ''}${c.isCurrent ? ' is-current' : ''}`}>
						<div class="changelog-meta">
							<code class="changelog-hash">{c.hash}</code>
							{c.date && changelogTime(c.date)}
							{c.isNew && <span class="changelog-badge is-new">{copy.changelogNew}</span>}
							{c.isCurrent && <span class="changelog-badge is-current">{copy.changelogCurrent}</span>}
						</div>
						<p class="changelog-subject">{c.subject}</p>
					</li>
				))}
			</ul>
		) as HTMLUListElement
		return dispose
	})
	const d = dialog(
		copy.changelog,
		[
			summary,
			items!,
			(
				<div class="dialog-actions">
					{close}
					{updateBtn}
				</div>
			) as HTMLDivElement,
		],
		updateBtn ?? close,
		'Changelog dialog-changelog',
	)
	d.addEventListener('close', dispose)
}
