/**
 * Public business details. Nothing here is invented: anything not yet supplied stays null
 * and pages say so honestly instead of showing a made-up value.
 */
const env = import.meta.env;

/** Shown on Contact/policies only once a real mailbox exists. Set VITE_SUPPORT_EMAIL. */
export const SUPPORT_EMAIL: string | null = (env.VITE_SUPPORT_EMAIL as string | undefined)?.trim() || null;

/** Registered business name and address. Set once confirmed. */
export const LEGAL_NAME: string | null = (env.VITE_LEGAL_NAME as string | undefined)?.trim() || null;
export const LEGAL_ADDRESS: string | null = (env.VITE_LEGAL_ADDRESS as string | undefined)?.trim() || null;

/**
 * Policies show a "draft for review" notice and highlight unconfirmed items until this is
 * set to "reviewed" — only do that after a qualified Ghanaian lawyer has reviewed them.
 */
export const POLICIES_REVIEWED = (env.VITE_POLICIES_STATUS as string | undefined) === 'reviewed';

export const POLICY_LAST_UPDATED = '24 October 2026';

/** Matches DOWNLOAD_URL_TTL_SECONDS on the server (default 300). */
export const DOWNLOAD_LINK_MINUTES = 5;
