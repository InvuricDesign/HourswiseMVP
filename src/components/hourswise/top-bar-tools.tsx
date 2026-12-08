"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Bell01, BookOpen01, HelpCircle, Keyboard01, Mail01, Rocket01, XClose } from "@untitledui/icons";
import {
    Button as AriaButton,
    Dialog as AriaDialog,
    DialogTrigger as AriaDialogTrigger,
    Heading as AriaHeading,
    Popover as AriaPopover,
} from "react-aria-components";
import { Dialog, Modal, ModalOverlay } from "@/components/application/modals/modal";
import { Dropdown } from "@/components/base/dropdown/dropdown";
import { UpgradeSheet } from "@/components/hourswise/plan/request-upgrade";
import { type ShellNotification, useShell } from "@/components/hourswise/shell-context";
import { cx } from "@/utils/cx";

/**
 * Top bar tools on every page (Product Definition 6): the notification bell with its inbox,
 * and the Help menu (?). Rendered by PageFrame and the project header.
 */
export const TopBarTools = () => {
    const shell = useShell();
    if (!shell) return null;
    return (
        <div className="flex items-center gap-1">
            <NotificationBell />
            <HelpMenu />
        </div>
    );
};

const iconButton =
    "relative flex size-9 items-center justify-center rounded-lg text-fg-quaternary outline-focus-ring transition hover:bg-primary_hover hover:text-fg-quaternary_hover focus-visible:outline-2 pressed:bg-secondary";

const timeAgo = (iso: string) => {
    const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours} h ago`;
    const days = Math.round(hours / 24);
    return days === 1 ? "Yesterday" : `${days} days ago`;
};

const NotificationBell = () => {
    const shell = useShell()!;
    const [, startTransition] = useTransition();
    const [items, markLocal] = useOptimistic(shell.notifications, (state: ShellNotification[], ids: string[] | "all") =>
        state.map((n) => (ids === "all" || ids.includes(n.id) ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n)),
    );
    const unread = items.filter((n) => !n.readAt).length + Math.max(0, shell.unread - shell.notifications.filter((n) => !n.readAt).length);

    const markRead = (ids: string[] | "all") =>
        startTransition(async () => {
            markLocal(ids);
            await shell.onMarkRead?.(ids);
        });

    return (
        <AriaDialogTrigger>
            <AriaButton aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className={iconButton}>
                <Bell01 className="size-5" />
                {unread > 0 && (
                    <span className="absolute top-1.5 right-1.5 flex min-w-4 items-center justify-center rounded-full bg-brand-solid px-1 text-[10px] leading-4 font-semibold text-white ring-2 ring-white">
                        {unread > 9 ? "9+" : unread}
                    </span>
                )}
            </AriaButton>
            <AriaPopover
                placement="bottom end"
                offset={6}
                className="w-[min(380px,calc(100vw-24px))] origin-top-right overflow-hidden rounded-xl bg-primary shadow-lg ring-1 ring-secondary outline-hidden entering:duration-150 entering:animate-in entering:fade-in entering:zoom-in-95 exiting:duration-100 exiting:animate-out exiting:fade-out"
            >
                <AriaDialog className="outline-hidden" aria-label="Notifications">
                    <div className="flex items-center justify-between border-b border-secondary px-4 py-3">
                        <span className="font-display text-md font-semibold text-primary">Notifications</span>
                        {unread > 0 && (
                            <button
                                onClick={() => markRead("all")}
                                className="rounded text-sm font-semibold text-brand-secondary outline-focus-ring transition hover:text-brand-secondary_hover focus-visible:outline-2"
                            >
                                Mark all as read
                            </button>
                        )}
                    </div>
                    {items.length === 0 ? (
                        <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
                            <span className="flex size-10 items-center justify-center rounded-lg bg-primary text-fg-brand-primary shadow-xs ring-1 ring-secondary">
                                <Bell01 className="size-5" />
                            </span>
                            <div className="flex flex-col gap-1">
                                <p className="text-sm font-semibold text-primary">No notifications yet</p>
                                <p className="text-sm text-tertiary">Requests, assignments and updates for you will show here.</p>
                            </div>
                        </div>
                    ) : (
                        <ul className="max-h-[420px] overflow-y-auto py-1">
                            {items.map((n) => (
                                <li key={n.id}>
                                    <a
                                        href={n.link ? shell.hrefFor(n.link) : undefined}
                                        onClick={() => !n.readAt && markRead([n.id])}
                                        className="flex gap-3 px-4 py-3 transition hover:bg-primary_hover"
                                    >
                                        <span
                                            className={cx("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-brand-solid")}
                                            aria-hidden
                                        />
                                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                            <span className={cx("text-sm", n.readAt ? "text-secondary" : "font-semibold text-primary")}>{n.title}</span>
                                            {n.body && <span className="line-clamp-2 text-sm text-tertiary">{n.body}</span>}
                                            <span className="text-xs text-quaternary">{timeAgo(n.createdAt)}</span>
                                        </span>
                                    </a>
                                </li>
                            ))}
                        </ul>
                    )}
                </AriaDialog>
            </AriaPopover>
        </AriaDialogTrigger>
    );
};

const SHORTCUTS: { keys: string[]; label: string }[] = [
    { keys: ["⌘", "K"], label: "Search (arrives with search)" },
    { keys: ["Esc"], label: "Close a dialog or menu" },
];

const HelpMenu = () => {
    const shell = useShell()!;
    const [shortcutsOpen, setShortcutsOpen] = useState(false);
    const [upgradeOpen, setUpgradeOpen] = useState(false);
    const mail = (subject: string) =>
        shell.supportEmail ? `mailto:${shell.supportEmail}?subject=${encodeURIComponent(`${subject}: ${shell.workspaceName}`)}` : undefined;

    return (
        <>
            <Dropdown.Root>
                <AriaButton aria-label="Help" className={iconButton}>
                    <HelpCircle className="size-5" />
                </AriaButton>
                <Dropdown.Popover placement="bottom end" className="w-64">
                    <Dropdown.Menu
                        onAction={(key) => {
                            if (key === "shortcuts") setShortcutsOpen(true);
                            if (key === "upgrade" && shell.canRequestUpgrade) setUpgradeOpen(true);
                        }}
                        disabledKeys={shell.supportEmail ? [] : shell.canRequestUpgrade ? ["support"] : ["upgrade", "support"]}
                    >
                        <Dropdown.Item id="checklist" icon={BookOpen01} href={shell.hrefFor("/home?checklist=show")} label="Show getting started checklist" />
                        <Dropdown.Item id="shortcuts" icon={Keyboard01} label="Keyboard shortcuts" />
                        <Dropdown.Separator />
                        <Dropdown.Item
                            id="upgrade"
                            icon={Rocket01}
                            href={shell.canRequestUpgrade ? undefined : mail("Upgrade request")}
                            label="Request an upgrade"
                        />
                        <Dropdown.Item id="support" icon={Mail01} href={mail("Support")} label="Contact support" />
                    </Dropdown.Menu>
                </Dropdown.Popover>
            </Dropdown.Root>

            <UpgradeSheet open={upgradeOpen} onClose={() => setUpgradeOpen(false)} />

            <ModalOverlay isOpen={shortcutsOpen} onOpenChange={setShortcutsOpen} isDismissable>
                <Modal className="max-w-md">
                    <Dialog>
                        <div className="flex w-full flex-col gap-4 p-6">
                            <div className="flex items-start justify-between gap-4">
                                <AriaHeading slot="title" className="font-display text-lg font-semibold text-primary">
                                    Keyboard shortcuts
                                </AriaHeading>
                                <button
                                    onClick={() => setShortcutsOpen(false)}
                                    aria-label="Close"
                                    className="rounded-md p-1 text-fg-quaternary transition hover:bg-primary_hover"
                                >
                                    <XClose className="size-5" />
                                </button>
                            </div>
                            <ul className="flex flex-col divide-y divide-secondary">
                                {SHORTCUTS.map((s) => (
                                    <li key={s.label} className="flex items-center justify-between py-2.5 text-sm text-secondary">
                                        {s.label}
                                        <span className="flex gap-1">
                                            {s.keys.map((k) => (
                                                <kbd
                                                    key={k}
                                                    className="min-w-6 rounded border border-secondary px-1.5 text-center font-body text-xs text-tertiary"
                                                >
                                                    {k}
                                                </kbd>
                                            ))}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </Dialog>
                </Modal>
            </ModalOverlay>
        </>
    );
};
