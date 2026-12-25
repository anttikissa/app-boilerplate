// Uploads one file as the raw request body: POST /api/files?name=menu.pdf. Post it with a message next.
import { maxFileBytes, saveFile } from '../files'
import { readBytes } from '../http'
import { ok, route } from '../route'

export const POST = route(
	'user',
	async (c) =>
		ok(saveFile(await readBytes(c.req, maxFileBytes), c.url.searchParams.get('name') ?? '', c.auth.user.id), 201),
	{ limit: 30 },
)
