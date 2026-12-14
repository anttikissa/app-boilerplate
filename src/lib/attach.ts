// Uploads a picked, pasted or dropped file for a chat message. Photos shrink to at most 2048 px first,
// so a phone picture stays small.
import type { Attachment } from '../../shared/chat'
import { parse } from '../../shared/ason'

import { ApiError } from '../api'

const MAX = 2048
const shrinkable = ['image/jpeg', 'image/png', 'image/webp']

const encode = (canvas: HTMLCanvasElement, type: string) =>
	new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.85))

async function shrink(file: File): Promise<Blob> {
	const bitmap = await createImageBitmap(file)
	const scale = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height))
	if (scale === 1 && file.size < 1_000_000) return (bitmap.close(), file)
	const canvas = document.createElement('canvas')
	canvas.width = Math.max(1, Math.round(bitmap.width * scale))
	canvas.height = Math.max(1, Math.round(bitmap.height * scale))
	canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
	bitmap.close()
	let blob = await encode(canvas, 'image/webp')
	if (blob?.type !== 'image/webp') blob = await encode(canvas, 'image/jpeg')
	return blob ?? file
}

export async function upload(file: File): Promise<Attachment> {
	const body = shrinkable.includes(file.type) ? await shrink(file) : file
	let res: Response
	try {
		res = await fetch(`/api/files?name=${encodeURIComponent(file.name || 'file')}`, {
			method: 'POST',
			headers: { accept: 'application/ason' },
			body,
		})
	} catch {
		throw new ApiError(0, 'offline', 'Could not reach the server. Check the connection and try again.')
	}
	const value = parse(await res.text()) as any
	if (!res.ok) throw new ApiError(res.status, value?.error ?? 'error', value?.message ?? `HTTP ${res.status}`)
	return value
}
