// Edit the current status and its expiration.
import './Status.css'
import { statusTextProblem } from '../../shared/rules'
import { copy } from '../copy'
import { dialog } from './Dialog'
import { toast } from './Toast'
import { field, form } from './Form'
import { pickEmoji } from './EmojiPicker'
import { clearStatus, setStatus, shownStatus, state } from '../state'
import { setStatusOpener } from '../lib/profile'
import { time } from '../lib/time'
// When a "Clear after" choice ends, as an ISO time; null for never.
function clearAt(choice: string) {
	const d = new Date()
	if (choice === 'never') return null
	if (choice === 'm30') d.setMinutes(d.getMinutes() + 30)
	else if (choice === 'h1') d.setHours(d.getHours() + 1)
	else if (choice === 'h4') d.setHours(d.getHours() + 4)
	else {
		d.setDate(d.getDate() + (choice === 'today' ? 1 : 7 - ((d.getDay() + 6) % 7)))
		d.setHours(0, 0, 0, 0)
	}
	return d.toISOString()
}

setStatusOpener(openStatus)
export function openStatus() {
	const current = shownStatus(state.me?.status)
	let emoji = current?.emoji ?? ''
	const emojiButton: HTMLButtonElement = (
		<button
			type="button"
			class="emoji-choose"
			aria-label={copy.chooseEmoji}
			title={copy.chooseEmoji}
			onClick={() =>
				pickEmoji(
					emojiButton,
					(e) => (emojiButton.textContent = emoji = e),
					emoji ? () => ((emoji = ''), (emojiButton.textContent = '💬')) : undefined,
				)
			}
		>
			{emoji || '💬'}
		</button>
	) as HTMLButtonElement
	const text = field(
		copy.status,
		{ name: 'text', value: current?.text ?? '', placeholder: copy.statusPlaceholder, autocomplete: 'off' },
		statusTextProblem,
	)
	const until = (
		<select id="status-until">
			{current?.expiresAt && <option value="keep">{copy.keepUntil(time(current.expiresAt, state.clock))}</option>}
			{Object.entries(copy.clearAfterOptions).map(([k, label]) => (
				<option value={k}>{label}</option>
			))}
		</select>
	) as HTMLSelectElement
	const cancel = (
		<button type="button" onClick={() => d.close()}>
			{copy.cancel}
		</button>
	) as HTMLButtonElement
	const clear =
		current &&
		((
			<button
				type="button"
				onClick={() =>
					clearStatus().then(
						() => d.close(),
						(e) => toast(e.message),
					)
				}
			>
				{copy.clearStatus}
			</button>
		) as HTMLButtonElement)
	text.el.insertBefore(
		(
			<div class="status-row">
				{emojiButton}
				{text.input}
			</div>
		) as HTMLDivElement,
		text.el.lastChild,
	)
	const f = form(
		[text],
		(
			<button type="submit" class="primary">
				{copy.save}
			</button>
		) as HTMLButtonElement,
		async () => {
			await setStatus(text.value(), emoji, until.value === 'keep' ? current!.expiresAt : clearAt(until.value))
			d.close()
		},
		...(clear ? [clear] : []),
		cancel,
	)
	f.insertBefore(
		(
			<div class="field">
				<label for="status-until">{copy.clearAfter}</label>
				{until}
			</div>
		) as HTMLDivElement,
		f.querySelector('.form-error'),
	)
	const d = dialog(copy.setStatus, [f], text.input, 'Status')
}
