// Two writers who edit the same text at once end with the same text.
import { expect, test } from 'bun:test'
import { apply, diff, transform, type Edit } from './edit'

test('diff finds the one changed span', () => {
	expect(diff('Lunch at noon', 'Lunch at one')).toEqual({ at: 9, del: 4, ins: 'one' })
	expect(diff('aaa', 'aaaa')).toEqual({ at: 3, del: 0, ins: 'a' })
	expect(diff('', '')).toEqual({ at: 0, del: 0, ins: '' })
	for (const [a, b] of [
		['abc', 'xbz'],
		['hello', ''],
		['', 'hi'],
		['abab', 'ab'],
	])
		expect(apply(a, diff(a, b))).toBe(b)
})

test('typing at opposite ends preserves the actual insertion points', () => {
	const text = 'a'.repeat(50)
	const left = diff(text, 'a' + text, 1)
	const right = diff(text, text + 'b', 51)
	expect(apply(apply(text, right), transform(left, right))).toBe('a' + text + 'b')
	expect(apply(apply(text, left), transform(right, left, true))).toBe('a' + text + 'b')
	expect(diff(text, text.slice(1), 0)).toEqual({ at: 0, del: 1, ins: '' })
})

test('edits keep both halves of a UTF-16 pair together', () => {
	const first = diff('😀', '😄')
	const second = diff('😀', '😃')
	expect(apply('😄', transform(second, first))).toBe('😄😃')
	expect(apply('😃', transform(first, second, true))).toBe('😄😃')
	expect(diff('😀', '🨀')).toEqual({ at: 0, del: 2, ins: '🨀' })
})

test('transform shifts, keeps and trims edits', () => {
	const p = { at: 0, del: 0, ins: 'Hi ' }
	expect(transform({ at: 5, del: 1, ins: 'x' }, p)).toEqual({ at: 8, del: 1, ins: 'x' })
	expect(transform({ at: 0, del: 0, ins: 'a' }, p)).toEqual({ at: 3, del: 0, ins: 'a' })
	expect(transform({ at: 0, del: 0, ins: 'a' }, p, true)).toEqual({ at: 0, del: 0, ins: 'a' })
	expect(transform({ at: 0, del: 2, ins: '' }, { at: 5, del: 1, ins: '' })).toEqual({ at: 0, del: 2, ins: '' })
	expect(transform({ at: 2, del: 4, ins: '' }, { at: 4, del: 4, ins: 'y' })).toEqual({ at: 2, del: 2, ins: '' })
	expect(transform({ at: 1, del: 5, ins: '' }, { at: 2, del: 1, ins: 'y' })).toEqual({ at: 1, del: 5, ins: '' })
	expect(transform({ at: 2, del: 1, ins: 'y' }, { at: 1, del: 5, ins: '' })).toEqual({ at: 1, del: 0, ins: '' })
})

test('two writers converge in the order the server applied them', () => {
	let seed = 1
	const rand = (n: number) => ((seed = (seed * 48271) % 2147483647), seed % n)
	const edit = (t: string): Edit => {
		const at = rand(t.length + 1)
		return { at, del: rand(t.length - at + 1), ins: 'xyz'.slice(0, rand(3)) }
	}
	for (let i = 0; i < 5000; i++) {
		const text = 'abcdefgh'.slice(0, rand(9))
		const [r, mine] = [edit(text), edit(text)]
		const server = apply(apply(text, r), transform(mine, r))
		expect(apply(apply(text, mine), transform(r, mine, true))).toBe(server)
	}
})
