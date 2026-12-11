// The signed-in user's profile photo: set it to an uploaded image (POST /api/files first) or remove it.
// Either adds a user change, so every client updates the photo beside the user's messages.
import { isImage } from '../../../shared/chat'
import { attachment } from '../../files'
import { db } from '../../db'
import { body, fail, pub } from '../../http'
import { given, ok, route } from '../../route'
import { user } from '../../status'
import { record } from '../../sync'

function setPhoto(userId: string, file: string | null) {
	db.query('UPDATE users SET photo = ? WHERE id = ?').run(file, userId)
	record('user', userId, null)
}

export const PUT = route('user', body({ file: pub(given('file')) }), (c) => {
	if (!isImage(attachment(c.body.file, '')))
		fail(422, 'invalid', 'Choose a PNG, GIF, JPEG or WebP image.', { field: 'file' })
	setPhoto(c.auth.user.id, c.body.file)
	return ok({ user: user(c.auth.user.id) })
})

export const DELETE = route('user', (c) => {
	setPhoto(c.auth.user.id, null)
	return { status: 204 }
})
