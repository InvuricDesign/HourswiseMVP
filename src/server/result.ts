/**
 * Every service returns a Result instead of throwing, so screens can always show
 * a clear message and a way to retry (an SOW requirement for every flow).
 */
export type ServiceError = {
    /** Stable code the UI can switch on. */
    code: string;
    /** Plain language message that is safe to show to the user. */
    message: string;
    /** Field level messages for inline form errors. */
    fieldErrors?: Record<string, string>;
};

export type Result<T> = { ok: true; data: T } | { ok: false; error: ServiceError };

export const ok = <T>(data: T): Result<T> => ({ ok: true, data });

export const fail = (code: string, message: string, fieldErrors?: Record<string, string>): Result<never> => ({
    ok: false,
    error: { code, message, fieldErrors },
});

export const GENERIC_ERROR = "Something went wrong on our side. Please try again.";
export const NETWORK_ERROR = "We couldn't reach the server. Check your connection and try again.";
