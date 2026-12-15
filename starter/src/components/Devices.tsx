// Devices and agents have separate codes and can be signed out individually.
import type { Session } from '../../shared/session'
import { api } from '../api'
import { deviceLabel } from '../lib/device'
import { confirmAction, promptBox } from './Prompt'
export async function login(code?: string) {
	await api('POST', code === undefined ? '/api/users' : '/api/sessions', { code, label: deviceLabel(), cookie: true })
	location.reload()
}
export function join() {
	const input = (<input aria-label="Sign-in code" autocomplete="one-time-code" required />) as HTMLInputElement
	promptBox(
		'Sign in with a code',
		[(<p>On your other device, open My devices and choose Sign in on another device.</p>) as HTMLElement, input],
		'Sign in',
		() => login(input.value),
	)
}
export async function devices() {
	const { sessions } = await api<{ sessions: Session[] }>('GET', '/api/sessions')
	const last = !sessions.some((s) => !s.current && s.kind === 'device')
	async function code(agent: boolean) {
		try {
			const { code } = await api(
				'POST',
				agent ? '/api/pairing-codes' : '/api/device-codes',
				agent ? { readOnly: false, expiresInDays: 1 } : undefined,
			)
			promptBox(agent ? 'Connect an agent' : 'Sign in on another device', [
				(
					<p>
						{agent
							? 'Give this code only to an agent you trust. It can read and edit for one day.'
							: 'On the other device, choose Use my existing account and enter this code within ten minutes.'}
					</p>
				) as HTMLElement,
				(<strong>{code}</strong>) as HTMLElement,
			])
		} catch (e) {
			confirmAction('Could not get a code', (e as Error).message)
		}
	}
	const box = promptBox('My devices', [
		...sessions.map(
			(s) =>
				(
					<div class="row">
						<span>
							{s.label}
							{s.current ? ' (this device)' : ''}
						</span>
						{!s.current && (
							<button
								type="button"
								onClick={() =>
									confirmAction('Sign out ' + s.label + '?', 'This ends its access.', 'Sign out', async () => {
										await api('DELETE', '/api/sessions/' + s.id)
										box.close()
										await devices()
									})
								}
							>
								Sign out
							</button>
						)}
					</div>
				) as HTMLElement,
		),
		(
			<button type="button" onClick={() => code(false)}>
				Sign in on another device
			</button>
		) as HTMLElement,
		(
			<button type="button" onClick={() => code(true)}>
				Connect an agent
			</button>
		) as HTMLElement,
		(
			<button
				type="button"
				onClick={() =>
					confirmAction(
						'Sign out on this device?',
						last
							? 'This is your last signed-in device. If you sign out, you will permanently lose access to this account. The shared note will stay available to everyone else.'
							: 'You can sign back in with a code from your other device.',
						'Sign out',
						async () => {
							await api('DELETE', '/api/sessions/current')
							location.reload()
						},
					)
				}
			>
				Sign out on this device
			</button>
		) as HTMLElement,
	])
}
