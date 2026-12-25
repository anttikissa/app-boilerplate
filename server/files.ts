// Files people attach to messages. Each is saved once as config.files/<secret id>.<ext>, with its uploader in
// the uploads table; the app decides who may open it (see serveFile).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { type Attachment, isVideo } from '../shared/chat'
import { secretId } from '../shared/tid'
import { config } from './config'
import { db } from './db'
import { fail } from './http'

export const maxFileBytes = 100_000_000
export const maxEmojiBytes = 2_000_000
export const maxEmojiDim = 2048
const fileName = /^[0-9a-z]{16}\.[0-9a-z]{1,8}$/

// The size and extension of a PNG, GIF, JPEG or WebP image, or null for any other file.
export function imageInfo(b: Uint8Array): { w: number; h: number; ext: string } | null {
	const d = new DataView(b.buffer, b.byteOffset, b.byteLength)
	const ascii = (at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n))
	if (b.length < 30) return null
	if (ascii(1, 3) === 'PNG') return { w: d.getUint32(16), h: d.getUint32(20), ext: 'png' }
	if (ascii(0, 3) === 'GIF') return { w: d.getUint16(6, true), h: d.getUint16(8, true), ext: 'gif' }
	if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
		const chunk = ascii(12, 4)
		const u24 = (at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16)
		if (chunk === 'VP8 ') return { w: d.getUint16(26, true) & 0x3fff, h: d.getUint16(28, true) & 0x3fff, ext: 'webp' }
		if (chunk === 'VP8L') {
			const n = d.getUint32(21, true)
			return { w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1, ext: 'webp' }
		}
		if (chunk === 'VP8X') return { w: u24(24) + 1, h: u24(27) + 1, ext: 'webp' }
		return null
	}
	if (b[0] !== 0xff || b[1] !== 0xd8) return null
	// A JPEG: walk the segments to the frame header (SOF0 to SOF15 but DHT, JPG and DAC).
	for (let i = 2; i + 9 < b.length; i += 2 + d.getUint16(i + 2)) {
		if (b[i] !== 0xff) return null
		const marker = b[i + 1]!
		if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
			return { w: d.getUint16(i + 7), h: d.getUint16(i + 5), ext: 'jpg' }
	}
	return null
}

// The display size of an MP4 or MOV video: its first visual track's size, turned when the track is rotated (as
// phones record portrait video). Null for any other file.
export function videoSize(b: Uint8Array): { w: number; h: number } | null {
	const d = new DataView(b.buffer, b.byteOffset, b.byteLength)
	const ascii = (at: number) => String.fromCharCode(...b.subarray(at, at + 4))
	// Finds tkhd boxes inside moov > trak, walking only the container boxes on the way.
	const walk = (from: number, to: number): { w: number; h: number } | null => {
		for (let at = from; at + 8 <= to;) {
			let size = d.getUint32(at)
			let head = 8
			if (size === 1 && at + 16 <= to) ((size = Number(d.getBigUint64(at + 8))), (head = 16))
			else if (size === 0) size = to - at
			if (size < head || at + size > to) return null
			const type = ascii(at + 4)
			if (type === 'moov' || type === 'trak') {
				const found = walk(at + head, at + size)
				if (found) return found
			} else if (type === 'tkhd') {
				const matrix = at + head + (b[at + head] === 1 ? 52 : 40)
				if (matrix + 44 > at + size) return null
				const w = d.getUint32(matrix + 36) >>> 16
				const h = d.getUint32(matrix + 40) >>> 16
				if (w && h) return d.getInt32(matrix) === 0 ? { w: h, h: w } : { w, h }
			}
			at += size
		}
		return null
	}
	return b.length >= 8 && ascii(4) === 'ftyp' ? walk(0, b.length) : null
}

function describe(file: string, name: string, data: Uint8Array): Attachment {
	const size = imageInfo(data) ?? (isVideo({ file }) ? videoSize(data) : null)
	return { file, name, size: data.length, ...(size && { w: size.w, h: size.h }) }
}

// Saves an upload; an image gets the extension of its real type, any other file the one in its name.
// channelId is set for a file sent at once, as the importer does; else the first message that sends it sets it.
export function saveFile(data: Uint8Array, name: string, userId: string, channelId: string | null = null): Attachment {
	if (!data.length) fail(422, 'invalid', 'The file is empty.')
	if (data.length > maxFileBytes) fail(413, 'too_large', 'Files are at most 100 MB.')
	const ext = imageInfo(data)?.ext ?? /\.([0-9a-z]{1,8})$/i.exec(name)?.[1]!.toLowerCase() ?? 'bin'
	const file = `${secretId(16)}.${ext}`
	mkdirSync(config.files, { recursive: true })
	writeFileSync(`${config.files}/${file}`, data)
	db.query('INSERT INTO uploads (file, user_id, channel_id, created_at) VALUES (?, ?, ?, ?)').run(
		file,
		userId,
		channelId,
		Date.now(),
	)
	return describe(file, name.trim().slice(0, 200) || file, data)
}

// A profile photo in two sizes, as WebP: small for avatars beside names (64 points at 3x) and large for the
// profile page and zoom. Neither is larger than its source. Rejects bytes that are not an image.
export async function photoSizes(data: Uint8Array) {
	const { width, height } = await new Bun.Image(data).metadata()
	const size = (px: number) => {
		const k = Math.min(1, px / Math.max(width, height))
		const w = Math.round(width * k)
		const h = Math.round(height * k)
		return new Bun.Image(data).resize(w, h).webp({ quality: 82 }).bytes()
	}
	const [small, large] = await Promise.all([size(192), size(1024)])
	return { small, large }
}

// Saves both sizes of a profile photo as the user's uploads, named as the users table stores them.
export function savePhoto(sizes: { small: Uint8Array; large: Uint8Array }, userId: string) {
	return {
		photo: saveFile(sizes.small, 'photo.webp', userId).file,
		photoLarge: saveFile(sizes.large, 'photo.webp', userId).file,
	}
}

// Saves a validated custom emoji image (PNG, GIF, JPEG or WebP, bounded in size and dimensions).
// Returns the stored file name, or null when the bytes are not an acceptable image.
export function saveEmojiImage(data: Uint8Array): string | null {
	if (!data.length || data.length > maxEmojiBytes) return null
	const info = imageInfo(data)
	if (!info || info.w <= 0 || info.h <= 0 || info.w > maxEmojiDim || info.h > maxEmojiDim) return null
	const file = `${secretId(16)}.${info.ext}`
	mkdirSync(config.files, { recursive: true })
	writeFileSync(`${config.files}/${file}`, data)
	return file
}

// An attachment the client names by its saved file, rebuilt from the bytes so a client cannot fake its size.
export function attachment(file: string, name: string): Attachment {
	let data: Uint8Array | null = null
	if (fileName.test(file))
		try {
			data = readFileSync(`${config.files}/${file}`)
		} catch {}
	if (!data) fail(422, 'invalid', 'Upload each file first with POST /api/files.', { field: 'files' })
	return describe(file, name.trim().slice(0, 200) || file, data)
}

// Removes unattached uploads older than maxAgeMs, leaving message attachments, profile photos and emoji intact.
export function pruneUploads(maxAgeMs = 30 * 86_400_000, now = Date.now()) {
	const cutoff = now - maxAgeMs
	const stale = db
		.query<{ file: string }, [number]>(
			`SELECT u.file FROM uploads u
			 WHERE u.channel_id IS NULL AND u.created_at < ?
			   AND NOT EXISTS (SELECT 1 FROM users WHERE photo = u.file OR photo_large = u.file)
			   AND NOT EXISTS (SELECT 1 FROM custom_emoji WHERE file = u.file)`,
		)
		.all(cutoff)
	if (!stale.length) return 0
	const del = db.query('DELETE FROM uploads WHERE file = ?')
	for (const { file } of stale) {
		del.run(file)
		rmSync(`${config.files}/${file}`, { force: true })
	}
	return stale.length
}

// Inline types; every other file (including PDF, HTML and SVG) downloads so untrusted uploads never run here.
const inline: Record<string, string> = {
	png: 'image/png',
	gif: 'image/gif',
	jpg: 'image/jpeg',
	webp: 'image/webp',
	mp4: 'video/mp4',
	m4v: 'video/mp4',
	mov: 'video/quicktime',
	webm: 'video/webm',
}

// A file the viewer may open; any other answers 404, so nobody learns that it exists. Byte ranges let
// videos seek (Safari plays no video without them).
export async function serveFile(req: Request, path: string, mayOpen: (name: string) => boolean) {
	const name = path.slice('/files/'.length)
	const file = Bun.file(`${config.files}/${name}`)
	if (!fileName.test(name) || !(await file.exists()) || !mayOpen(name))
		return new Response('Not found', { status: 404, headers: { 'x-content-type-options': 'nosniff' } })
	const type = inline[name.split('.')[1]!]
	const headers: Record<string, string> = {
		'content-type': type ?? 'application/octet-stream',
		'cache-control': 'private, max-age=31536000, immutable',
		'accept-ranges': 'bytes',
		'x-content-type-options': 'nosniff',
		'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
		...(config.prod && !config.test ? { 'strict-transport-security': 'max-age=31536000' } : {}),
	}
	if (!type) headers['content-disposition'] = 'attachment'
	const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '')
	if (!range || (!range[1] && !range[2])) return new Response(file, { headers })
	const size = file.size
	const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
	const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
	if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } })
	return new Response(file.slice(start, end + 1), {
		status: 206,
		headers: { ...headers, 'content-range': `bytes ${start}-${end}/${size}` },
	})
}
