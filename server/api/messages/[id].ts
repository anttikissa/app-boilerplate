// One message: read, edit or delete it.
import * as chat from '../../chat'
import { attachment } from '../../files'
import { body, fail, privateText, pub } from '../../http'
import { ok, route } from '../../route'
import { Schema, v } from '../../validate'
import { messageProblem } from '../../../shared/rules'

const EditFiles = v
	.array(v.object({ file: v.string('file must be a string.'), name: v.string('name must be a string.') }))
	.max(10, 'Attach at most 10 files.')

// Preserve "" so PATCH { text: "", files: [...] } clears the caption while omitting text keeps it.
const OptionalText = new Schema<string | undefined>((value, path, issues) => {
	if (value === undefined) return undefined
	if (typeof value === 'string') return value
	issues.push({ path, code: 'type', message: 'text must be a string.' })
	return undefined
})

const EditMessage = body({
	text: privateText(OptionalText),
	files: pub(EditFiles.optional()),
})

export const GET = route('guest', (c) => ok(chat.message(c.params.id, c.auth?.user.id ?? '')))

export const PATCH = route('user', EditMessage, async (c) => {
	const { text, files } = c.body
	if (text === undefined && files === undefined) fail(422, 'invalid', 'Send text or files to edit.')
	const relay = chat.relayedMessage(c.params.id, c.auth.user.id, true)
	if (relay) {
		if (files !== undefined) fail(422, 'invalid', 'Files cannot be changed in a mirrored channel yet.')
		const problem = messageProblem(text!)
		if (problem) fail(422, 'invalid', problem, { field: 'text' })
		await relay.edit(c.params.id, text!)
		return ok(chat.message(c.params.id, c.auth.user.id))
	}
	const attached = files?.map((f) => attachment(f.file, f.name))
	return ok(chat.editMessage(c.params.id, c.auth.user.id, text, attached))
})

export const DELETE = route('user', async (c) => {
	const relay = chat.relayedMessage(c.params.id, c.auth.user.id, true)
	if (!relay) return ok(chat.deleteMessage(c.params.id, c.auth.user.id))
	await relay.remove(c.params.id)
	return ok(chat.message(c.params.id, c.auth.user.id))
})
