// The signed-in user's profile photo: set it from an uploaded image (POST /api/files first) or remove it.
// The server saves the photo in two sizes, and either change adds a user change, so every client updates it.
import { readFileSync } from 'node:fs'
import { isImage } from '../../../shared/chat'
import { mayOpen } from '../../chat'
import { config } from '../../config'
import { attachment, photoSizes, savePhoto } from '../../files'
import { db } from '../../db'
import { body, fail, pub } from '../../http'
import { given, ok, route } from '../../route'
import { user } from '../../status'
import { record } from '../../sync'

function setPhoto(userId: string, photo: { photo: string; photoLarge: string } | null) {
	db.query('UPDATE users SET photo = ?, photo_large = ? WHERE id = ?').run(
		photo?.photo ?? null,
		photo?.photoLarge ?? null,
		userId,
	)
	record('user', userId, null)
}

export const PUT = route('user', body({ file: pub(given('file')) }), async (c) => {
	const invalid = () => fail(422, 'invalid', 'Choose a PNG, GIF, JPEG or WebP image.', { field: 'file' })
	if (!mayOpen(c.body.file, c.auth.user.id) || !isImage(attachment(c.body.file, ''))) invalid()
	const sizes = await photoSizes(readFileSync(`${config.files}/${c.body.file}`)).catch(invalid)
	setPhoto(c.auth.user.id, savePhoto(sizes, c.auth.user.id))
	return ok({ user: user(c.auth.user.id) })
})

export const DELETE = route('user', (c) => {
	setPhoto(c.auth.user.id, null)
	return { status: 204 }
})
