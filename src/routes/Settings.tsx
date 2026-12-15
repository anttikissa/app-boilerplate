// Settings: profile photo, clock, notifications, logged-in devices and agent tokens, agent pairing, password,
// update and account controls.
import { createSignal, For, onSettled, Show } from 'solid-js'
import { nameOf, type Session } from '../../shared/chat'
import { passwordProblem } from '../../shared/rules'
import { api } from '../api'
import { upload } from '../lib/attach'
import Avatar from '../components/Avatar'
import { copy } from '../copy'
import { cropPhoto } from '../components/Crop'
import Dialog from '../components/Dialog'
import { toast } from '../components/Toast'
import { onHeaderTopTap, topJump } from '../lib/dom'
import { field, form } from '../components/Form'
import { openEditProfile } from '../components/EditProfile'
import {
	buildVersion,
	type Clock,
	openProfile,
	removePhoto,
	savePreferences,
	setPhoto,
	setState,
	state,
} from '../state'
import BackIcon from '../components/BackIcon'
import { showChangelog } from '../components/UpdatePill'
import './Settings.css'

const when = (iso: string) =>
	new Intl.DateTimeFormat(undefined, {
		dateStyle: 'medium',
		timeStyle: 'short',
		hour12: state.clock === 'auto' ? undefined : state.clock === '12',
	}).format(new Date(iso))

const fail = (e: Error) => toast(e.message)

export default function Settings() {
	let head!: HTMLElement
	let body!: HTMLDivElement
	let picker!: HTMLInputElement
	// The device list is server data the store does not hold.
	const [sessions, setSessions] = createSignal<Session[]>([])
	const [pushStatus, setPushStatus] = createSignal('')
	const [deleting, setDeleting] = createSignal(false)
	const load = async () => setSessions((await api<{ sessions: Session[] }>('GET', '/api/sessions')).sessions)

	onSettled(() => {
		load().catch(fail)
	})

	async function pickPhoto() {
		const file = picker.files?.[0]
		picker.value = ''
		if (!file) return
		try {
			const cropped = await cropPhoto(file)
			if (cropped) await setPhoto((await upload(cropped)).file)
		} catch (e) {
			fail(e as Error)
		}
	}

	const tags = (s: Session) =>
		[s.current && copy.thisDevice, s.kind === 'agent' && copy.agent, s.readOnly && copy.readOnly].filter(
			Boolean,
		) as string[]
	const available = () => state.serverVersion !== buildVersion

	const view = (
		<section class="Settings">
			<header ref={head}>
				<a href="/" class="back" aria-label={copy.back}>
					<BackIcon />
				</a>
				<h1>{copy.settings}</h1>
			</header>
			<div class="body" ref={body}>
				<div class="content">
					<Section title={copy.profile}>
						<Show when={state.me}>
							{(me) => (
								<div class="photo">
									<Avatar user={me()} large />
									<div class="stack">
										<div class="summary">
											<div class="name">{nameOf(me())}</div>
											{nameOf(me()) !== me().username && <div class="meta">@{me().username}</div>}
											{me().title && <div class="meta">{me().title}</div>}
										</div>
										<div class="actions">
											<button type="button" onClick={openEditProfile}>
												{copy.editProfile}
											</button>
											<button type="button" onClick={() => openProfile(me().username)}>
												{copy.viewProfile}
											</button>
											<button type="button" onClick={() => picker.click()}>
												{copy.changePhoto}
											</button>
											<Show when={me().photo}>
												<button type="button" onClick={() => removePhoto().catch(fail)}>
													{copy.removePhoto}
												</button>
											</Show>
										</div>
									</div>
									<input ref={picker} type="file" accept="image/*" hidden onChange={pickPhoto} />
								</div>
							)}
						</Show>
					</Section>
					<Section title="Chat style">
						<a href="/settings/chat-style">Customize chat style</a>
					</Section>
					<Section title={copy.clock}>
						<label for="clock" class="visually-hidden">
							{copy.clock}
						</label>
						<select
							id="clock"
							value={state.clock}
							onChange={(e) => savePreferences({ clock: e.currentTarget.value as Clock })}
						>
							<option value="auto" selected={state.clock === 'auto'}>
								{copy.clockAuto}
							</option>
							<option value="12" selected={state.clock === '12'}>
								{copy.clock12}
							</option>
							<option value="24" selected={state.clock === '24'}>
								{copy.clock24}
							</option>
						</select>
					</Section>
					<Section title={copy.notifications}>
						<p class="status-note">{pushStatus()}</p>
						<div class="actions">
							<button
								type="button"
								onClick={async () => {
									setPushStatus(await enablePush().catch((e) => e.message))
									load()
								}}
							>
								{copy.turnOnNotifications}
							</button>
						</div>
					</Section>
					<Section title={copy.devices}>
						<ul class="sessions">
							<For each={sessions()}>
								{(s) => (
									<li class="session">
										<div class="main">
											<div class="label">
												<span>{s.label}</span>
												<For each={tags(s)}>{(t) => <span class="badge">{t}</span>}</For>
											</div>
											<div class="meta">
												{`${copy.added} ${when(s.createdAt)}, ${copy.lastUsed} ${when(s.lastUsedAt)}`}
												{s.expiresAt ? `, ${copy.expires} ${when(s.expiresAt)}` : ''}
											</div>
										</div>
										{(s.push || !s.current) && (
											<div class="actions">
												{s.push && (
													<button
														type="button"
														onClick={() =>
															api('POST', `/api/sessions/${s.id}/test-push`).then(() => toast(copy.testSent), fail)
														}
													>
														{copy.testNotification}
													</button>
												)}
												{!s.current && (
													<button type="button" onClick={() => api('DELETE', `/api/sessions/${s.id}`).then(load, fail)}>
														{copy.revoke}
													</button>
												)}
											</div>
										)}
									</li>
								)}
							</For>
						</ul>
						<div class="actions">
							<button type="button" onClick={() => api('DELETE', '/api/sessions').then(load, fail)}>
								{copy.logOutOthers}
							</button>
						</div>
					</Section>
					<Section title={copy.connectAgent}>
						<Pairing reload={load} />
					</Section>
					<Section title={copy.changePassword}>{passwordForm()}</Section>
					<Section title={copy.updateApp}>
						<div class="stack">
							<p>
								{available() ? copy.updateAvailable(state.serverVersion, buildVersion) : copy.upToDate(buildVersion)}
							</p>
							<div class="actions">
								{available() && (
									<button type="button" class="primary" onClick={() => location.reload()}>
										{copy.updateApp}
									</button>
								)}
								<button type="button" onClick={showChangelog}>
									{copy.whatsNew}
								</button>
							</div>
						</div>
					</Section>
					<Section title={copy.account}>
						<div class="actions">
							<button
								type="button"
								onClick={() => api('DELETE', '/api/sessions/current').finally(() => location.assign('/'))}
							>
								{copy.logOut}
							</button>
							<button type="button" class="danger" onClick={() => setDeleting(true)}>
								{copy.deleteAccount}
							</button>
						</div>
					</Section>
				</div>
			</div>
			<Show when={deleting()}>
				<DeleteAccount onClose={() => setDeleting(false)} />
			</Show>
		</section>
	)
	onHeaderTopTap(head, topJump(body))
	return view
}

function Section(props: { title: string; children: any }) {
	return (
		<section class="section">
			<h2>{props.title}</h2>
			{props.children}
		</section>
	)
}

// Makes a one-time code an agent trades for a token, and shows it until the next one.
function Pairing(props: { reload: () => void }) {
	const [readOnly, setReadOnly] = createSignal(false)
	const [days, setDays] = createSignal('')
	const [code, setCode] = createSignal<{ code: string; expiresAt: string }>()
	async function make() {
		try {
			const made = await api<{ code: string; expiresAt: string }>('POST', '/api/pairing-codes', {
				readOnly: readOnly(),
				expiresInDays: days() ? Number(days()) : null,
			})
			setCode({ ...made, code: made.code.toUpperCase() })
			setTimeout(props.reload, 10_000)
		} catch (e) {
			fail(e as Error)
		}
	}
	return (
		<div class="pairing-form">
			<label class="checkbox">
				<input type="checkbox" onChange={(e) => setReadOnly(e.currentTarget.checked)} />
				<span>{copy.readOnlyToken}</span>
			</label>
			<div class="field">
				<label for="pair-exp">{copy.tokenExpiry}</label>
				<select id="pair-exp" onChange={(e) => setDays(e.currentTarget.value)}>
					<option value="">{copy.never}</option>
					<For each={[1, 7, 30, 365]}>{(n) => <option value={String(n)}>{copy.days(n)}</option>}</For>
				</select>
			</div>
			<div class="actions">
				<button type="button" class="primary" onClick={make}>
					{copy.makeCode}
				</button>
			</div>
			<div class="pairing" role="status">
				<Show when={code()}>
					{(c) => (
						<>
							<div class="code-row">
								<p class="code">{c().code}</p>
								<button
									type="button"
									onClick={() =>
										navigator.clipboard?.writeText(c().code).then(
											() => toast(copy.codeCopied),
											() => {},
										)
									}
								>
									{copy.copyCode}
								</button>
							</div>
							<p class="meta">
								{copy.connectAgentHelp} {copy.codeExpires(when(c().expiresAt))}
							</p>
						</>
					)}
				</Show>
			</div>
		</div>
	)
}

// Asks for permission (only here, after the user's click), subscribes and registers this device.
async function enablePush() {
	if (!('serviceWorker' in navigator) || !('PushManager' in window)) return copy.notificationsUnsupported
	if ((await Notification.requestPermission()) !== 'granted') return copy.notificationsBlocked
	const { publicKey } = await api<{ publicKey: string | null }>('GET', '/api/push/key')
	if (!publicKey) return copy.notificationsUnavailable
	const reg = await navigator.serviceWorker.ready
	const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })
	await api('PUT', '/api/sessions/current/push', { web: sub.toJSON() })
	return copy.notificationsOn
}

function passwordForm() {
	const current = field(
		copy.currentPassword,
		{ name: 'current', type: 'password', autocomplete: 'current-password' },
		(v) => (v ? '' : 'Enter your current password.'),
	)
	const next = field(
		copy.newPassword,
		{ name: 'password', type: 'password', autocomplete: 'new-password' },
		passwordProblem,
	)
	const f = form(
		[current, next],
		(<button type="submit">{copy.changePassword}</button>) as HTMLButtonElement,
		async () => {
			await api('PUT', '/api/me/password', { current: current.value(), password: next.value() })
			f.reset()
			toast(copy.passwordChanged)
		},
	)
	return f
}

function DeleteAccount(props: { onClose: () => void }) {
	const password = field(
		copy.password,
		{ name: 'password', type: 'password', autocomplete: 'current-password', autofocus: true },
		(v) => (v ? '' : 'Enter your password.'),
	)
	return (
		<Dialog onClose={props.onClose}>
			<h2>{copy.deleteAccount}</h2>
			<p>{copy.deleteAccountHelp}</p>
			{form(
				[password],
				(
					<button type="submit" class="danger">
						{copy.deleteAccount}
					</button>
				) as HTMLButtonElement,
				async () => {
					await api('DELETE', '/api/me', { password: password.value() })
					setState((s) => void (s.me = null))
					location.assign('/')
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
