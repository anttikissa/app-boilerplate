// Create a channel from the sidebar.
import { channelNameProblem } from '../../shared/rules'
import { copy } from '../copy'
import { dialog } from './Dialog'
import { field, form } from './Form'
import { createChannel } from '../state'
export function openNewChannel() {
	const name = field(copy.channelName, { name: 'name', autocapitalize: 'none' }, channelNameProblem)
	const isPrivate = (<input type="checkbox" />) as HTMLInputElement
	const cancel = (<button type="button">{copy.cancel}</button>) as HTMLButtonElement
	const f = form(
		[name],
		(
			<button type="submit" class="primary">
				{copy.create}
			</button>
		) as HTMLButtonElement,
		async () => {
			await createChannel(name.value(), isPrivate.checked)
			d.close()
		},
		cancel,
	)
	f.insertBefore(
		(
			<label class="checkbox">
				{isPrivate}
				<span>{copy.privateChannel}</span>
			</label>
		) as HTMLLabelElement,
		f.querySelector('.form-error'),
	)
	const d = dialog(copy.newChannel, [f], name.input)
	cancel.addEventListener('click', () => d.close())
}
