// Typed ids keep server and client suffix lengths while preserving their timestamp.
import { expect, test } from 'bun:test'
import { readCode, tid, tidAt, tidTime } from './tid'

test('typed ids use two random characters by default and four for clients', () => {
	const time = 1700000000000
	const pattern = /^[a-z][0123456789abcdefghjkmnpqrstvwxyz]+$/
	for (const [id, length] of [
		[tidAt('m', time), 12],
		[tidAt('k', time, 4), 14],
	] as const) {
		expect(id.length).toBe(length)
		expect(pattern.test(id)).toBe(true)
		expect(tidTime(id)).toBe(time)
	}
	expect(tid('m').length).toBe(12)
	expect(tid('k', 4).length).toBe(14)
})

test('an id needs a whole, non-negative time', () => {
	for (const ms of [1700000000000.5, NaN, -1]) {
		let error = ''
		try {
			tidAt('m', ms)
		} catch (e) {
			error = String(e)
		}
		expect(error).toBe(`Error: Invalid tid time: ${ms}`)
	}
})

test('codes read leniently', () => {
	expect(readCode('O1-iL a')).toBe('0111a')
})
