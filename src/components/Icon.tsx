// Draw the shared line icons in chat controls.
export default function Icon(props: { paths: string[]; size: number; class?: string }) {
	return (
		<svg
			class={['Icon', props.class]}
			viewBox="0 0 16 16"
			width={props.size}
			height={props.size}
			fill="none"
			stroke="currentColor"
			stroke-width="1.6"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			{props.paths.map((d) => (
				<path d={d} />
			))}
		</svg>
	)
}
