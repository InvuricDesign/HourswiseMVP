"use client";

import { type ReactNode, createContext, useContext } from "react";

/** One in app notification as the bell shows it. */
export type ShellNotification = { id: string; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string };

export type ShellTopBar = {
    notifications: ShellNotification[];
    unread: number;
    /** Marks notifications read (server action). */
    onMarkRead?: (ids: string[] | "all") => Promise<void>;
    /** Support address for Contact support and Request an upgrade; items are off without it. */
    supportEmail: string | null;
    workspaceName: string;
    /** Admins and PMs send Request an upgrade in the app (M19.03); others email support. */
    canRequestUpgrade?: boolean;
    hrefFor: (href: string) => string;
};

const ShellContext = createContext<ShellTopBar | null>(null);

export const ShellProvider = ({ value, children }: { value: ShellTopBar; children: ReactNode }) => (
    <ShellContext.Provider value={value}>{children}</ShellContext.Provider>
);

/** Null outside the app shell (auth pages, onboarding), where the top bar tools are not shown. */
export const useShell = () => useContext(ShellContext);
