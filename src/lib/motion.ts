/** The duration of a transition: none under reduced motion. */
export const motion = (ms: number) =>
	matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms;
