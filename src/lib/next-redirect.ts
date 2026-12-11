/** True for the error Next.js throws to carry out redirect() inside a server action; it must be passed on, not shown. */
export const isRedirect = (e: unknown) =>
    Boolean(e && typeof e === "object" && "digest" in e && String((e as { digest?: string }).digest).startsWith("NEXT_REDIRECT"));
