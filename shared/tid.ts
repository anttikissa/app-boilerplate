// Typed id: type char + 9 chars of ms timestamp + 2 random chars, e.g. m1m62w782yzt. Ids sort by creation time.
// The server and the web client both make ids and secrets here, in lowercase Crockford base32.

export const alphabet = '0123456789abcdefghjkmnpqrstvwxyz'
// Strictly increasing per process, so ids made in the same millisecond cannot collide.
// Over 1000 ids per second the timestamp runs ahead of the clock.
let last = 0
let warned = false

export function tid(type: string, random = 2) {
	last = Math.max(Date.now(), last + 1)
	const ahead = last - Date.now()
	if (ahead > 3000 && !warned) {
		warned = true
		console.log(
			`${new Date().toISOString()} WARNING tid: ids run ${ahead} ms ahead of the clock (over 1000 ids per second)`,
		)
	}
	if (!ahead) warned = false
	return tidAt(type, last, random)
}

// An id for something made at the given time, such as an imported message.
export function tidAt(type: string, ms: number, random = 2) {
	if (!/^[a-zA-Z]$/.test(type)) throw new Error(`Invalid tid type: ${type}`)
	if (!Number.isSafeInteger(ms) || ms < 0) throw new Error(`Invalid tid time: ${ms}`)
	let id = ''
	for (let t = ms, i = 0; i < 9; i++, t = Math.floor(t / 32)) id = alphabet[t % 32] + id
	for (const byte of crypto.getRandomValues(new Uint8Array(random))) id += alphabet[byte % 32]
	return type + id
}

// The creation time of a tid, in ms.
export function tidTime(id: string) {
	let t = 0
	for (const c of id.slice(1, 10)) t = t * 32 + alphabet.indexOf(c)
	return t
}

// An unguessable id for things reachable by URL alone: 12 characters (60 bits) name image and
// other files; tokens and cookies use 25 (125 bits, under a UUID's 128).
export function secretId(length = 12) {
	return Array.from(crypto.getRandomValues(new Uint8Array(length)), (b) => alphabet[b % 32]).join('')
}

// Reads a code as Crockford base32 leniently: any case, o as 0, i and l as 1, spaces and dashes dropped.
export function readCode(code: string) {
	return code.toLowerCase().replace(/[\s-]/g, '').replace(/o/g, '0').replace(/[il]/g, '1')
}
