// The account's clock and message typography share one set of defaults across clients.
export const faces = [
	'System',
	'Inter',
	'Geist',
	'Plus Jakarta Sans',
	'Lato',
	'Atkinson Hyperlegible Next',
	'IBM Plex Sans',
	'DM Sans',
	'Hanken Grotesk',
	'Work Sans',
] as const
export const messageGaps = [8, 12, 16, 20]
export const defaults = {
	face: 'System' as (typeof faces)[number],
	size: 16,
	leading: 22,
	name: 1.25,
	paragraph: 0.5,
	messageGap: 20,
	light: 400,
	dark: 300,
}
export const limits = (size: number): [number, number] => [Math.round(size * 1.2), Math.round(size * 1.7)]
export type Preferences = { clock: 'auto' | '12' | '24'; chatStyle: typeof defaults }
