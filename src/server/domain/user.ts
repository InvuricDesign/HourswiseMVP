export type AuthUser = {
    id: string;
    email: string;
    fullName: string | null;
    emailVerified: boolean;
};

/**
 * Free email providers. A Set gives O(1) lookups; used to decide whether an email's
 * domain says something about the company (work email) or nothing (personal email).
 */
const PERSONAL_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
    "gmail.com",
    "googlemail.com",
    "yahoo.com",
    "yahoo.co.in",
    "outlook.com",
    "hotmail.com",
    "live.com",
    "msn.com",
    "icloud.com",
    "me.com",
    "aol.com",
    "proton.me",
    "protonmail.com",
    "zoho.com",
    "rediffmail.com",
    "gmx.com",
    "yandex.com",
]);

/** The company domain of a work email, or null for personal email providers. */
export function workDomainOf(email: string): string | null {
    const domain = email.split("@")[1]?.trim().toLowerCase();
    if (!domain || PERSONAL_EMAIL_DOMAINS.has(domain)) return null;
    return domain;
}
