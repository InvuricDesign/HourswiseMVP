/** What AI actions say when AI can't run (M02.05: non Admins are told to ask their Admin). */
export function aiOffMessage(reason: string | null | undefined, isAdmin: boolean): string {
    if (reason === "disabled")
        return isAdmin
            ? "AI is off for this workspace. Turn it on in Settings, or continue manually."
            : "AI is off for this workspace. Ask your Admin, or continue manually.";
    if (reason === "out_of_credits") return "This month's AI credits are used up. Continue manually.";
    if (reason === "not_configured") return "AI isn't set up yet. Continue manually.";
    return "AI isn't available right now. Continue manually.";
}
