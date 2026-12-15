// Two writers who edit the same text at once end with the same text.
import { expect, test } from 'bun:test'
import { apply, diff, rebase, transform, type Edit } from './edit'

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

const insert = (at: number, ins: string, del = 0): Edit => ({ at, ins, del })
const remove = (at: number, del: number) => insert(at, '', del)

function scenario(name: string, text: string, a: Edit, b: Edit, expected: string, reversed = expected) {
	test(name, () => {
		for (const [first, second, result] of [
			[a, b, expected],
			[b, a, reversed],
		] as const) {
			expect(apply(apply(text, first), transform(second, first))).toBe(result)
			expect(apply(apply(text, second), transform(first, second, true))).toBe(result)
		}
	})
}

scenario('empty note', '', insert(0, 'World'), insert(0, 'Hello'), 'WorldHello', 'HelloWorld')
scenario('same gap', 'ab', insert(1, 'X'), insert(1, 'Y'), 'aXYb', 'aYXb')
scenario('backspace beside typing', 'abc', remove(1, 1), insert(2, 'X'), 'aXc')
scenario('adjacent replacements', 'abcd', insert(1, 'X', 1), insert(2, 'Y', 1), 'aXYd')
scenario('replace and append', 'old', insert(0, 'new', 3), insert(3, '!'), 'new!')
scenario('independent edits', 'red and blue', insert(0, 'green', 3), remove(8, 2), 'green and ue')
scenario('paste and delete a line', 'a\nb\n', insert(0, 'x\ny\n'), remove(2, 2), 'x\ny\na\n')
scenario('overlapping deletions', 'abcdef', remove(1, 3), remove(2, 3), 'af')
scenario('emoji beside typing', 'a😀b', insert(1, '😄', 2), insert(3, '!'), 'a😄!b')
const long = 'a'.repeat(9998)
scenario('nearly full note', long, insert(0, 'L'), insert(long.length, 'R'), 'L' + long + 'R')

test('a deletion surrounding new typing needs a choice in either order', () => {
	expect(rebase([insert(1, 'X')], remove(0, 2))).toBeNull()
	expect(rebase([remove(0, 2)], insert(1, 'X'))).toBeNull()
})

function writer(text: string) {
	const pending: Edit[] = []
	return {
		get value() {
			return text
		},
		type(at: number, key: string) {
			const next = text.slice(0, at) + key + text.slice(at)
			pending.push(diff(text, next, at + key.length))
			text = next
		},
		send: () => pending.shift(),
		receive(remote: Edit) {
			text = apply(text, rebase(pending, remote)!)
		},
	}
}

function deliver(a: ReturnType<typeof writer>, b: ReturnType<typeof writer>) {
	const edit = a.send()
	if (edit) b.receive(edit)
	return !!edit
}

test('typing at both ends leaves room for another writer in the middle', () => {
	for (const before of [0, 1, 2]) {
		const a = writer('ab'),
			b = writer('ab')
		a.type(0, 'L')
		a.type(3, 'R')
		b.type(1, 'X')
		for (let i = 0; i < before; i++) deliver(a, b)
		deliver(b, a)
		for (let i = before; i < 2; i++) deliver(a, b)
		expect([a.value, b.value]).toEqual(['LaXbR', 'LaXbR'])
	}
})

test('rapid typing at opposite ends survives random delivery delays', () => {
	const middle = 'a'.repeat(50)
	for (let seed = 1; seed <= 500; seed++) {
		let state = seed
		const rand = (n: number) => (state = (state * 48271) % 2147483647) % n
		const a = writer(middle),
			b = writer(middle)
		let left = '',
			right = ''
		for (let i = 0; i < 80; i++) {
			const key = ['a', 'b', '😀', '😄', ' ', '\n'][rand(6)]
			switch (rand(4)) {
				case 0:
					a.type(left.length, key)
					left += key
					break
				case 1:
					b.type(b.value.length, key)
					right += key
					break
				case 2:
					deliver(a, b)
					break
				case 3:
					deliver(b, a)
					break
			}
		}
		while (deliver(a, b) || deliver(b, a)) {}
		const expected = left + middle + right
		expect({ seed, a: a.value, b: b.value }).toEqual({ seed, a: expected, b: expected })
	}
})
