// Rate limits: at most n hits per key in a sliding window. Callers name the key (route group and IP or user).
const hits = new Map<string, number[]>()

// Seconds until the key may hit again, or 0. Records the hit when it is allowed.
export function take(key: string, n: number, windowMs: number) {
	const now = Date.now()
	const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
	if (recent.length >= n) return Math.ceil((recent[0] + windowMs - now) / 1000)
	recent.push(now)
	hits.set(key, recent)
	return 0
}

// Like take, but only checks; hit() records, e.g. only failed logins.
export function wait(key: string, n: number, windowMs: number) {
	const now = Date.now()
	const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
	return recent.length >= n ? Math.ceil((recent[0] + windowMs - now) / 1000) : 0
}

export function hit(key: string) {
	hits.set(key, [...(hits.get(key) ?? []), Date.now()])
}

export function reset(key: string) {
	hits.delete(key)
}

setInterval(() => {
	const now = Date.now()
	for (const [k, list] of hits) if (list.every((t) => now - t > 3_600_000)) hits.delete(k)
}, 3_600_000).unref()
