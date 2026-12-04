/** Result of a form server action. Shared by server actions and client forms. */
export type FormState = {
    status: "idle" | "error" | "success";
    /** Stable code the UI can switch on (e.g. email_in_use). */
    code?: string;
    message?: string;
    fieldErrors?: Record<string, string>;
    /** Echo of non-secret inputs so nothing is lost on error. */
    values?: Record<string, string>;
};

export const IDLE: FormState = { status: "idle" };
