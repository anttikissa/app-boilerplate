// Keep display choices private to the account, including changes sent to other sessions.
import { stringify } from '../../../shared/ason'
import { defaults, faces, limits } from '../../../shared/preferences'
import { db } from '../../db'
import { body, secret, fail } from '../../http'
import { ok, route } from '../../route'
import { lastSeq, preferences, record } from '../../sync'
import { v } from '../../validate'

const choice = (...values: number[]) => v.number().refine((n) => values.includes(n), 'Choose a supported value.')
const weight = choice(300, 400, 500, 600)
const style = v
	.object({
		face: v.oneOf([...faces]),
		size: v.int().min(14).max(17),
		leading: v.int(),
		name: choice(1, 1.25, 1.5, 2),
		paragraph: choice(0.25, 0.5, 0.75, 1),
		light: weight,
		dark: weight,
	})
	.refine((s) => {
		const [min, max] = limits(s.size)
		return s.leading >= min && s.leading <= max && (s.face !== 'Lato' || Math.max(s.light, s.dark) <= 400)
	}, 'Choose a supported leading and weight for this font.')
export const PATCH = route(
	'owner',
	body({
		clock: secret(v.oneOf(['auto', '12', '24']).optional()),
		chatStyle: secret(style.optional()),
		initial: secret(v.boolean().optional()),
	}),
	(c) => {
		const id = c.auth.user.id
		const { clock, chatStyle, initial } = c.body
		if (!clock && !chatStyle) fail(422, 'missing_preferences', 'Choose a clock format or chat style.')
		return db.transaction(() => {
			const old = preferences(id)
			if (initial && old) return ok({ preferences: old, seq: lastSeq() })
			const value = { clock: clock ?? old?.clock ?? 'auto', chatStyle: chatStyle ?? old?.chatStyle ?? defaults }
			db.query('UPDATE users SET preferences = ? WHERE id = ?').run(stringify(value, 'short'), id)
			record('preferences', id, null, id)
			return ok({ preferences: value, seq: lastSeq() })
		})()
	},
)
