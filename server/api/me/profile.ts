// The signed-in user's profile: read or replace display name, title, time zone, and custom About fields.
import { body, pub } from '../../http'
import { ok, route, rule } from '../../route'
import { setProfile, user } from '../../status'
import { v } from '../../validate'
import {
	displayNameProblem,
	maxProfileFields,
	profileFieldLabelProblem,
	profileFieldValueProblem,
	timezoneProblem,
	titleProblem,
} from '../../../shared/rules'

const ProfileFieldSchema = v.object(
	{
		label: rule(profileFieldLabelProblem).transform((s) => s.trim()),
		value: rule(profileFieldValueProblem).transform((s) => s.trim()),
	},
	'Send each profile field as { label, value }.',
)

const EditProfile = body({
	displayName: pub(
		rule(displayNameProblem)
			.transform((s) => s.trim() || null)
			.nullable(),
	),
	title: pub(
		rule(titleProblem)
			.transform((s) => s.trim() || null)
			.nullable(),
	),
	timezone: pub(
		rule(timezoneProblem)
			.transform((s) => s.trim() || null)
			.nullable(),
	),
	fields: pub(
		v
			.array(ProfileFieldSchema, 'Send fields as an array of { label, value }.')
			.max(maxProfileFields, `Keep at most ${maxProfileFields} profile fields.`)
			.default([]),
	),
})

export const GET = route('user', (c) => ok({ user: user(c.auth.user.id) }))

export const PUT = route('user', EditProfile, (c) => {
	const { displayName, title, timezone, fields } = c.body
	setProfile(c.auth.user.id, { displayName, title, timezone, fields })
	return ok({ user: user(c.auth.user.id) })
})
