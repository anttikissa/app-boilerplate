// Create a channel from the sidebar.
import { channelNameProblem } from '../../shared/rules'
import { copy } from '../copy'
import Dialog from './Dialog'
import { field, form } from './Form'
import { createChannel } from '../state'
export default function NewChannel(props: { onClose: () => void }) {
	const name = field(copy.channelName, { name: 'name', autocapitalize: 'none', autofocus: true }, channelNameProblem)
	const isPrivate = (<input type="checkbox" />) as HTMLInputElement
	const f = form(
		[name],
		(
			<button type="submit" class="primary">
				{copy.create}
			</button>
		) as HTMLButtonElement,
		async () => {
			await createChannel(name.value(), isPrivate.checked)
			props.onClose()
		},
		(
			<button type="button" onClick={props.onClose}>
				{copy.cancel}
			</button>
		) as HTMLButtonElement,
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
	return (
		<Dialog onClose={props.onClose}>
			<h2>{copy.newChannel}</h2>
			{f}
		</Dialog>
	)
}
