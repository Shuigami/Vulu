/** What the bell tells about (server/social-notifications.ts), each kind can be turned off. */
export const SOCIAL_KINDS = ['follow', 'comment', 'reaction', 'list_like', 'review_like'] as const;
export type SocialKind = (typeof SOCIAL_KINDS)[number];
