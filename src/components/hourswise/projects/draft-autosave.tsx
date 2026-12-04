"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Save01 } from "@untitledui/icons";
import { Button } from "@/components/base/buttons/button";

/**
 * Keeps an unsaved form on this device so nothing typed is lost, and warns
 * before the user leaves with unsaved changes (browser close and in-app links).
 * Storage is per browser: a light convenience, not a server-side draft.
 */

const PREFIX = "hw_draft:";
type Stored<T> = { values: T; savedAt: number };

const read = <T,>(key: string): Stored<T> | null => {
    try {
        const raw = window.localStorage.getItem(PREFIX + key);
        return raw ? (JSON.parse(raw) as Stored<T>) : null;
    } catch {
        return null;
    }
};

const write = (key: string, data: unknown) => {
    try {
        window.localStorage.setItem(PREFIX + key, JSON.stringify(data));
    } catch {
        /* storage full or blocked: autosave is best effort */
    }
};

export const clearDraft = (key: string) => {
    try {
        window.localStorage.removeItem(PREFIX + key);
    } catch {
        /* ignore */
    }
};

/** Whether a saved draft exists, for a "Continue your draft" link elsewhere. */
export const useSavedDraft = <T,>(key: string) => {
    const [draft, setDraft] = useState<Stored<T> | null>(null);
    useEffect(() => setDraft(read<T>(key)), [key]);
    return draft;
};

export function useDraftAutosave<T>(key: string | undefined, values: T, initial: T, saveAgainWhen?: unknown) {
    const initialJson = useRef(JSON.stringify(initial));
    const [restorable, setRestorable] = useState<Stored<T> | null>(null);
    const [leaveHref, setLeaveHref] = useState<string | null>(null);
    const submitting = useRef(false);
    const dirty = JSON.stringify(values) !== initialJson.current;

    // Offer a saved draft that differs from what the form opened with.
    useEffect(() => {
        if (!key) return;
        const saved = read<T>(key);
        if (saved && JSON.stringify(saved.values) !== initialJson.current) setRestorable(saved);
    }, [key]);

    // Save shortly after typing stops. Re-saves after a failed submit too.
    useEffect(() => {
        if (!key || !dirty || restorable) return;
        submitting.current = false;
        const t = setTimeout(() => write(key, { values, savedAt: Date.now() }), 400);
        return () => clearTimeout(t);
    }, [key, values, dirty, restorable, saveAgainWhen]);

    // Warn before closing the tab or following an in-app link with unsaved changes.
    useEffect(() => {
        if (!dirty) return;
        const onBeforeUnload = (e: BeforeUnloadEvent) => {
            if (submitting.current) return;
            e.preventDefault();
        };
        const onClick = (e: MouseEvent) => {
            if (submitting.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            const a = (e.target as HTMLElement).closest("a[href]") as HTMLAnchorElement | null;
            if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
            const url = new URL(a.href, window.location.href);
            if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.hash)) return;
            e.preventDefault();
            e.stopPropagation();
            setLeaveHref(url.pathname + url.search + url.hash);
        };
        window.addEventListener("beforeunload", onBeforeUnload);
        document.addEventListener("click", onClick, true);
        return () => {
            window.removeEventListener("beforeunload", onBeforeUnload);
            document.removeEventListener("click", onClick, true);
        };
    }, [dirty]);

    const markSubmitting = useCallback(() => {
        submitting.current = true;
    }, []);

    const discard = useCallback(() => {
        if (key) clearDraft(key);
        setRestorable(null);
    }, [key]);

    const leave = () => {
        submitting.current = true;
        if (leaveHref) window.location.assign(leaveHref);
    };

    const leaveDialog = leaveHref ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/40 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-labelledby="leave-title">
            <div className="hw-rise w-full max-w-md rounded-xl bg-primary p-6 shadow-xl ring-1 ring-secondary">
                <span className="flex size-10 items-center justify-center rounded-lg bg-brand-primary text-fg-brand-primary">
                    <Save01 className="size-5" />
                </span>
                <h2 id="leave-title" className="mt-4 font-display text-lg font-semibold text-primary">
                    Leave before saving?
                </h2>
                <p className="mt-1 text-sm text-tertiary">
                    {key
                        ? "The project isn't created yet. Your draft stays on this device, so you can pick it up later from New project."
                        : "Your changes aren't saved yet. If you leave now, they'll be lost."}
                </p>
                <div className="mt-6 flex justify-end gap-2">
                    <Button color="secondary" size="md" onClick={leave}>
                        Leave
                    </Button>
                    <Button size="md" autoFocus onClick={() => setLeaveHref(null)}>
                        Keep editing
                    </Button>
                </div>
            </div>
        </div>
    ) : null;

    return { restorable, discard, markSubmitting, leaveDialog, clear: () => key && clearDraft(key) };
}

export const RestoreDraftBanner = ({ savedAt, onRestore, onDiscard }: { savedAt: number; onRestore: () => void; onDiscard: () => void }) => (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-brand-primary px-4 py-3 ring-1 ring-brand-200 ring-inset">
        <p className="flex items-center gap-2 text-sm text-brand-secondary">
            <Save01 className="size-4 shrink-0" />
            <span>
                <span className="font-semibold">You have an unsaved draft</span> from{" "}
                {new Date(savedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.
            </span>
        </p>
        <div className="flex gap-2">
            <Button size="sm" color="tertiary" onClick={onDiscard}>
                Discard
            </Button>
            <Button size="sm" onClick={onRestore}>
                Restore draft
            </Button>
        </div>
    </div>
);
