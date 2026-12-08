// Uploads one file as the raw request body: POST /api/files?name=menu.pdf. Post it with a message next.
import { saveFile } from '../files'
import { ok, route } from '../route'

export const POST = route('user', async (c) =>
	ok(saveFile(new Uint8Array(await c.req.arrayBuffer()), c.url.searchParams.get('name') ?? '', c.auth.user.id), 201),
)
