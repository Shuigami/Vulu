/** When a work was completed, as precisely as known. */
export type CompletedOn = {
	completedOn: string | null;
	completedPrecision: 'day' | 'month' | 'year' | 'unknown';
	completedAtRelease: boolean;
};
