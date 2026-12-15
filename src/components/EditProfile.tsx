// Edit profile fields, time zone and display name.
import './EditProfile.css'
import type { ProfileField } from '../../shared/chat'

import {
	displayNameProblem,
	maxProfileFields,
	profileFieldLabelProblem,
	profileFieldValueProblem,
	timezoneProblem,
	titleProblem,
} from '../../shared/rules'
import { copy } from '../copy'
import { createSignal, deep, For, Show, snapshot, untrack } from 'solid-js'
import Dialog from './Dialog'
import { toast } from './Toast'
import { field, form } from './Form'
import { state, updateProfile } from '../state'
const [open, setOpen] = createSignal(false)
export const openEditProfile = () => setOpen(true)
const timezones =
	(Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []

// The profile editor while it is open; the app shell renders this once.
export default function EditProfileDialog() {
	return (
		<Show when={open() && state.me}>
			<EditProfile onClose={() => setOpen(false)} />
		</Show>
	)
}

function EditProfile(props: { onClose: () => void }) {
	// The dialog edits the profile as it was on opening.
	const me = untrack(() => snapshot(deep(state.me!)))

	const displayName = field(
		copy.displayName,
		{ name: 'displayName', value: me.displayName ?? '', autocomplete: 'name', autofocus: true },
		displayNameProblem,
	)
	const title = field(
		copy.title,
		{ name: 'title', value: me.title ?? '', placeholder: copy.titlePlaceholder, autocomplete: 'organization-title' },
		titleProblem,
	)
	const timezone = field(
		copy.timezone,
		{ name: 'timezone', value: me.timezone ?? '', placeholder: copy.timezonePlaceholder, list: 'profile-timezones' },
		timezoneProblem,
	)
	const useMyTz = (
		<button
			type="button"
			class="quiet"
			onClick={() => {
				const local = Intl.DateTimeFormat().resolvedOptions().timeZone
				if (!local) return
				timezone.input.value = local
				timezone.check()
			}}
		>
			{copy.useMyTimezone}
		</button>
	) as HTMLButtonElement
	timezone.el.insertBefore(
		(
			<div class="tz-row">
				{timezone.input}
				{useMyTz}
			</div>
		) as HTMLDivElement,
		timezone.el.lastChild,
	)

	// Each row keeps its inputs; the list only adds and removes rows.
	type Row = { label: string; value: string; added?: boolean; labelEl?: HTMLInputElement; valueEl?: HTMLInputElement }
	const [rows, setRows] = createSignal<Row[]>((me.fields ?? []).map((f) => ({ label: f.label, value: f.value })))
	const fieldsError = (<div class="field-error" role="alert" />) as HTMLDivElement
	const aboutEditor = (
		<div class="field">
			<label>{copy.aboutSection}</label>
			<div class="profile-fields-editor">
				<For each={rows()}>
					{(row) => (
						<div class="profile-field-row">
							<input
								ref={(el: HTMLInputElement) => {
									row.labelEl = el
									// An added row takes focus once it is on the page.
									if (row.added) queueMicrotask(() => el.focus())
								}}
								type="text"
								value={row.label}
								placeholder={copy.fieldLabel}
								aria-label={copy.fieldLabel}
							/>
							<input
								ref={(el: HTMLInputElement) => (row.valueEl = el)}
								type="text"
								value={row.value}
								placeholder={copy.fieldValue}
								aria-label={copy.fieldValue}
							/>
							<button
								type="button"
								class="quiet"
								aria-label={copy.removeField}
								title={copy.removeField}
								onClick={() => {
									setRows((rs) => rs.filter((r) => r !== row))
									fieldsError.textContent = ''
								}}
							>
								×
							</button>
						</div>
					)}
				</For>
			</div>
			{fieldsError}
			<div class="actions">
				<button
					type="button"
					hidden={rows().length >= maxProfileFields}
					onClick={() => setRows((rs) => [...rs, { label: '', value: '', added: true }])}
				>
					{copy.addField}
				</button>
			</div>
		</div>
	) as HTMLDivElement

	const cancel = (
		<button type="button" onClick={props.onClose}>
			{copy.cancel}
		</button>
	) as HTMLButtonElement
	const f = form(
		[displayName, title, timezone],
		(
			<button type="submit" class="primary">
				{copy.save}
			</button>
		) as HTMLButtonElement,
		async () => {
			fieldsError.textContent = ''
			const fields: ProfileField[] = []
			for (const r of rows()) {
				const l = r.labelEl!.value.trim()
				const v = r.valueEl!.value.trim()
				if (!l && !v) continue
				const lp = profileFieldLabelProblem(l)
				if (lp) {
					fieldsError.textContent = lp
					r.labelEl!.focus()
					return
				}
				const vp = profileFieldValueProblem(v)
				if (vp) {
					fieldsError.textContent = vp
					r.valueEl!.focus()
					return
				}
				fields.push({ label: l, value: v })
			}
			await updateProfile({
				displayName: displayName.value(),
				title: title.value(),
				timezone: timezone.value(),
				fields,
			})
			toast(copy.profileSaved)
			props.onClose()
		},
		cancel,
	)
	f.insertBefore(aboutEditor, f.querySelector('.form-error'))
	return (
		<Dialog onClose={props.onClose} class="EditProfile dialog-profile">
			<h2>{copy.editProfile}</h2>
			{f}
			<datalist id="profile-timezones">
				{timezones.map((tz) => (
					<option value={tz} />
				))}
			</datalist>
		</Dialog>
	)
}
