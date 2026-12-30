/** The time "Tonight" opens on: 1 h, else the first one with something to offer. */
export const firstChoice = (picks: Record<number, unknown[]>) =>
	picks[60]?.length ? 60 : Number(Object.keys(picks).find((n) => picks[Number(n)].length) ?? 60);

/** Works shown at a time; the others behind "Something else". */
export const TONIGHT_SHOWN = 3;
