// The settings sections (#186), in menu order, with their icon (24 px stroke paths).
export const SECTIONS = [
	{ id: 'profile', icon: 'M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z' },
	{
		id: 'account',
		icon: 'M15.5 3a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11zM11.6 12.4 3 21M6.5 17.5l2 2M9 15l2 2'
	},
	{ id: 'privacy', icon: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4' },
	{ id: 'tracking', icon: 'M10 6h10M10 12h10M10 18h10M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2' },
	{
		id: 'notifications',
		icon: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0'
	},
	{ id: 'appearance', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18M12 8h7M12 13h9M12 18h6' },
	{
		id: 'data',
		icon: 'M4 6c0 1.7 3.6 3 8 3s8-1.3 8-3-3.6-3-8-3-8 1.3-8 3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3'
	},
	{
		id: 'goals',
		icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z'
	}
] as const;

export type SectionId = (typeof SECTIONS)[number]['id'];
