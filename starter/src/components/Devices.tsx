// Devices and agents have separate codes and can be signed out individually.
import { createSignal, For, Show } from 'solid-js'
import type { Session } from '../../shared/session'
import { api } from '../api'
import { attempt, confirmDialog } from './ConfirmDialog'
import Dialog from './Dialog'
export default function Devices(props: { sessions: Session[]; onClose: () => void; onChange: () => Promise<void> }) {
	const [code, setCode] = createSignal<{ agent: boolean; code: string }>()
	const last = () => !props.sessions.some((s) => !s.current && s.kind === 'device')
	const newCode = (agent: boolean) =>
		attempt(async () => {
			const { code } = await api<{ code: string }>(
				'POST',
				agent ? '/api/pairing-codes' : '/api/device-codes',
				agent ? { readOnly: false, expiresInDays: 1 } : undefined,
			)
			setCode({ agent, code })
		})
	return (
		<>
			<Dialog onClose={props.onClose}>
				<h2>My devices</h2>
				<For each={props.sessions}>
					{(s) => (
						<div class="row">
							<span>
								{s.label}
								{s.current ? ' (this device)' : ''}
							</span>
							<Show when={!s.current}>
								<button
									onClick={async () => {
										if (await confirmDialog('Sign out ' + s.label + '?', 'This ends its access.', 'Sign out'))
											await attempt(async () => {
												await api('DELETE', '/api/sessions/' + s.id)
												await props.onChange()
											})
									}}
								>
									Sign out
								</button>
							</Show>
						</div>
					)}
				</For>
				<button onClick={() => newCode(false)}>Sign in on another device</button>
				<button onClick={() => newCode(true)}>Connect an agent</button>
				<button
					onClick={async () => {
						if (
							await confirmDialog(
								'Sign out on this device?',
								last()
									? 'This is your last signed-in device. If you sign out, you will permanently lose access to this account. The shared note will stay available to everyone else.'
									: 'You can sign back in with a code from your other device.',
								'Sign out',
							)
						)
							await attempt(async () => {
								await api('DELETE', '/api/sessions/current')
								location.reload()
							})
					}}
				>
					Sign out on this device
				</button>
				<button onClick={props.onClose}>Close</button>
			</Dialog>
			<Show when={code()}>
				{(c) => (
					<Dialog onClose={() => setCode()}>
						<h2>{c().agent ? 'Connect an agent' : 'Sign in on another device'}</h2>
						<p>
							{c().agent
								? 'Give this code only to an agent you trust. It can read and edit for one day.'
								: 'On the other device, choose Use my existing account and enter this code within ten minutes.'}
						</p>
						<strong>{c().code}</strong>
						<button onClick={() => setCode()}>Close</button>
					</Dialog>
				)}
			</Show>
		</>
	)
}
