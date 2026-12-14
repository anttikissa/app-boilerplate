// Format message timestamps with the selected clock.

export const time = (iso: string, clock: string) => {
	const d = new Date(iso)
	const today = d.toDateString() === new Date().toDateString()
	return new Intl.DateTimeFormat(undefined, {
		hour: 'numeric',
		minute: '2-digit',
		...(today ? {} : { month: 'short', day: 'numeric' }),
		hour12: clock === 'auto' ? undefined : clock === '12',
	}).format(d)
}

// Hours and minutes only (3:01 or 15:01) for the narrow gutter beside grouped messages; the group header
// above already shows the date and AM/PM.
export const clockTime = (iso: string, clock: string) => {
	const parts = new Intl.DateTimeFormat(undefined, {
		hour: 'numeric',
		minute: '2-digit',
		hour12: clock === 'auto' ? undefined : clock === '12',
	}).formatToParts(new Date(iso))
	const from = parts.findIndex((p) => p.type === 'hour')
	const to = parts.findLastIndex((p) => p.type === 'minute')
	return parts
		.slice(from, to + 1)
		.map((p) => p.value)
		.join('')
}

export const fullTime = (iso: string, clock: string) => {
	const d = new Date(iso)
	const today = d.toDateString() === new Date().toDateString()
	const clockPart = new Intl.DateTimeFormat(undefined, {
		hour: 'numeric',
		minute: '2-digit',
		second: '2-digit',
		hour12: clock === 'auto' ? undefined : clock === '12',
	}).format(d)
	if (today) return `Today at ${clockPart}`
	const datePart = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(d)
	return `${datePart} at ${clockPart}`
}
