// Share the small action icons between chat controls.
import { copy } from '../copy'
export function menuIcon(paths: string[]) {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
	svg.setAttribute('viewBox', '0 0 16 16')
	svg.setAttribute('width', '16')
	svg.setAttribute('height', '16')
	svg.setAttribute('fill', 'none')
	svg.setAttribute('stroke', 'currentColor')
	svg.setAttribute('stroke-width', '1.5')
	svg.setAttribute('stroke-linecap', 'round')
	svg.setAttribute('stroke-linejoin', 'round')
	svg.setAttribute('aria-hidden', 'true')
	for (const d of paths) {
		const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
		path.setAttribute('d', d)
		svg.append(path)
	}
	return svg
}

export const lockIcon = () => {
	const svg = menuIcon([
		'M4.5 7.25h7a1 1 0 0 1 1 1v4.5a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-4.5a1 1 0 0 1 1-1Z',
		'M5.75 7.25V5a2.25 2.25 0 0 1 4.5 0v2.25',
	])
	svg.classList.add('lock')
	svg.setAttribute('role', 'img')
	svg.setAttribute('aria-label', copy.private)
	svg.removeAttribute('aria-hidden')
	return svg
}
export const replyIcon = () => menuIcon(['M6.5 4.25 2.75 8 6.5 11.75', 'M3.25 8H9.5A3.75 3.75 0 0 1 13.25 11.75'])
export const textIcon = () => menuIcon(['M3.5 3.5h9', 'M8 3.5v9'])
export const unreadIcon = () =>
	menuIcon([
		'M2.75 4.25h10.5a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1v-6.5a1 1 0 0 1 1-1Z',
		'M2.5 5.25 8 9l5.5-3.75',
	])

export const pinIcon = () =>
	menuIcon([
		'M9.5 2.75 13.25 6.5',
		'M10.25 3.5 6.75 7',
		'M12.5 5.75 9 9.25',
		'M5.5 5.75 10.25 10.5',
		'M7.875 8.125 2.75 13.25',
	])
export const editIcon = () => menuIcon(['M11.2 2.8a1.5 1.5 0 0 1 2.1 2.1L6 12.2l-3.2.8.8-3.2 7.6-7Z'])
export const deleteIcon = () =>
	menuIcon([
		'M3.25 4.5h9.5',
		'M6.25 4.5V3.25a.75.75 0 0 1 .75-.75h2a.75.75 0 0 1 .75.75V4.5',
		'M4.5 4.5l.6 8.25a1 1 0 0 0 1 .95h3.8a1 1 0 0 0 1-.95l.6-8.25',
	])

export const emojiIconPaths = [
	'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12Z',
	'M5.5 9.5a3 3 0 0 0 5 0',
	'M6 6.5h.01',
	'M10 6.5h.01',
]
export const fileIconPaths = [
	'M9 2.5H4.75a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h6.5a1 1 0 0 0 1-1V5.75L9 2.5Z',
	'M9 2.5v3.25h3.25',
]
export const attachIconPaths = [
	'M13 7.5 8.1 12.4a3 3 0 0 1-4.25-4.25l5.3-5.3a2 2 0 0 1 2.83 2.83L6.7 10.95a1 1 0 0 1-1.41-1.41L10 4.8',
]
export const chevronLeftPaths = ['M10 4.5 6.5 8l3.5 3.5']
export const chevronRightPaths = ['M6 4.5 9.5 8 6 11.5']
