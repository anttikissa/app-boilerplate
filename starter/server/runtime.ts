// Bound request sizes and migrate the database before serving the first note.
export const runtime = {
	paths: ['/api'],
	maxRequestBodySize: 65536,
	async start(_dev: boolean) {
		await import('./db')
	},
}
