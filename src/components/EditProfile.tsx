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
import { dialog } from './Dialog'
import { toast } from './Toast'
import { field, form } from './Form'
import { state, updateProfile } from '../state'
let tzListLoaded = false
function ensureTimezoneDatalist() {
	if (tzListLoaded) return
	tzListLoaded = true
	const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf
	if (!supported) return
	const list = (
		<datalist id="profile-timezones">
			{supported('timeZone').map((tz) => (
				<option value={tz} />
			))}
		</datalist>
	) as HTMLDataListElement
	document.body.append(list)
}

export function openEditProfile() {
	const me = state.me
	if (!me) return
	ensureTimezoneDatalist()

	const displayName = field(
		copy.displayName,
		{ name: 'displayName', value: me.displayName ?? '', autocomplete: 'name' },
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

	type Row = { label: HTMLInputElement; value: HTMLInputElement; el: HTMLElement }
	const rows: Row[] = []
	const rowsList = (<div class="profile-fields-editor" />) as HTMLDivElement
	const fieldsError = (<div class="field-error" role="alert" />) as HTMLDivElement
	const addBtn = (
		<button type="button" onClick={() => addRow('', '', true)}>
			{copy.addField}
		</button>
	) as HTMLButtonElement

	const syncAdd = () => {
		addBtn.hidden = rows.length >= maxProfileFields
	}
	const addRow = (l = '', v = '', focus = false) => {
		if (rows.length >= maxProfileFields) return
		const label = (
			<input type="text" value={l} placeholder={copy.fieldLabel} aria-label={copy.fieldLabel} />
		) as HTMLInputElement
		const value = (
			<input type="text" value={v} placeholder={copy.fieldValue} aria-label={copy.fieldValue} />
		) as HTMLInputElement
		const remove = (
			<button
				type="button"
				class="quiet"
				aria-label={copy.removeField}
				title={copy.removeField}
				onClick={() => {
					const i = rows.indexOf(row)
					if (i !== -1) rows.splice(i, 1)
					row.el.remove()
					fieldsError.textContent = ''
					syncAdd()
				}}
			>
				×
			</button>
		) as HTMLButtonElement
		const row: Row = {
			label,
			value,
			el: (
				<div class="profile-field-row">
					{label}
					{value}
					{remove}
				</div>
			) as HTMLDivElement,
		}
		rows.push(row)
		rowsList.append(row.el)
		syncAdd()
		if (focus) label.focus()
	}

	for (const item of me.fields ?? []) addRow(item.label, item.value)
	const aboutEditor = (
		<div class="field">
			<label>{copy.aboutSection}</label>
			{rowsList}
			{fieldsError}
			<div class="actions">{addBtn}</div>
		</div>
	) as HTMLDivElement

	const cancel = (
		<button type="button" onClick={() => d.close()}>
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
			for (const r of rows) {
				const l = r.label.value.trim()
				const v = r.value.value.trim()
				if (!l && !v) continue
				const lp = profileFieldLabelProblem(l)
				if (lp) {
					fieldsError.textContent = lp
					r.label.focus()
					return
				}
				const vp = profileFieldValueProblem(v)
				if (vp) {
					fieldsError.textContent = vp
					r.value.focus()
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
			d.close()
		},
		cancel,
	)
	f.insertBefore(aboutEditor, f.querySelector('.form-error'))
	const d = dialog(copy.editProfile, [f], displayName.input, 'EditProfile dialog-profile')
	d.addEventListener('click', (e) => {
		if (e.target === d) d.close()
	})
}
