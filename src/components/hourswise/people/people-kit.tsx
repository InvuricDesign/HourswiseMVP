"use client";

import { type ReactNode, useState } from "react";
import { Check, Copy01 } from "@untitledui/icons";
import { Dialog, Modal, ModalOverlay } from "@/components/application/modals/modal";
import { Button } from "@/components/base/buttons/button";
import { NativeSelect } from "@/components/base/select/select-native";
import { cx } from "@/utils/cx";

/** Shared pieces for People, Clients and project Team (Spec A, M03). */

export const ROLE_NAMES: Record<string, string> = {
    admin: "Admin",
    member: "Team Member",
    leadership: "Internal Leadership",
    pm: "PM",
    executive: "Client Executive",
    project_member: "Client Project Member",
    client: "Client",
};

export const initials = (name: string | null, email: string) => {
    const parts = (name?.trim() || email).split(/[\s@._-]+/).filter(Boolean);
    return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
};

export const PersonAvatar = ({ name, email, muted = false }: { name: string | null; email: string; muted?: boolean }) => (
    <span
        className={cx(
            "flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ring-1 ring-secondary",
            muted ? "bg-secondary text-quaternary" : "bg-tertiary text-secondary",
        )}
        aria-hidden
    >
        {initials(name, email)}
    </span>
);

export const PersonCell = ({ name, email, muted, children }: { name: string | null; email: string; muted?: boolean; children?: ReactNode }) => (
    <span className="flex min-w-0 items-center gap-3">
        <PersonAvatar name={name} email={email} muted={muted} />
        <span className="min-w-0">
            <span className={cx("block truncate font-semibold", muted ? "text-tertiary" : "text-primary")}>{name || email}</span>
            <span className="block truncate text-xs text-tertiary">{name ? email : children}</span>
            {name && children && <span className="block truncate text-xs text-tertiary">{children}</span>}
        </span>
    </span>
);

const PILL_TONES = {
    neutral: "bg-secondary text-secondary ring-secondary",
    brand: "bg-brand-primary text-brand-secondary ring-brand",
    success: "bg-success-primary text-success-primary ring-success_subtle",
    warning: "bg-warning-primary text-warning-primary ring-warning_subtle",
    muted: "bg-secondary text-quaternary ring-secondary",
} as const;

export const Pill = ({ tone = "neutral", children }: { tone?: keyof typeof PILL_TONES; children: ReactNode }) => (
    <span className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset", PILL_TONES[tone])}>
        {children}
    </span>
);

export const when = (iso: string | null) => {
    if (!iso) return "Never";
    const ms = Date.now() - new Date(iso).getTime();
    const min = Math.round(ms / 60000);
    if (min < 2) return "Just now";
    if (min < 60) return `${min} minutes ago`;
    const h = Math.round(min / 60);
    if (h < 24) return `${h} ${h === 1 ? "hour" : "hours"} ago`;
    const d = Math.round(h / 24);
    if (d < 14) return `${d} ${d === 1 ? "day" : "days"} ago`;
    return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};

/** Copies a link and says so; falls back to selecting the text where the clipboard is blocked. */
export const CopyLink = ({ link, label = "Copy invite link", size = "sm" }: { link: string; label?: string; size?: "sm" | "md" }) => {
    const [copied, setCopied] = useState<"yes" | "manual" | null>(null);
    return (
        <span className="inline-flex flex-col gap-1">
            <Button
                size={size}
                color="secondary"
                iconLeading={copied === "yes" ? Check : Copy01}
                onClick={async () => {
                    try {
                        await navigator.clipboard.writeText(link);
                        setCopied("yes");
                        setTimeout(() => setCopied(null), 2500);
                    } catch {
                        setCopied("manual");
                    }
                }}
            >
                {copied === "yes" ? "Copied" : label}
            </Button>
            {copied === "manual" && (
                <input
                    readOnly
                    value={link}
                    onFocus={(e) => e.currentTarget.select()}
                    autoFocus
                    className="w-72 rounded-md bg-secondary px-2 py-1 text-xs text-secondary ring-1 ring-secondary"
                    aria-label="Invite link"
                />
            )}
        </span>
    );
};

/** A dialog in the locked look: white sheet, heading, body, actions at the bottom. */
export const Sheet = ({
    open,
    onClose,
    title,
    description,
    children,
    actions,
    width = "max-w-lg",
}: {
    open: boolean;
    onClose: () => void;
    title: string;
    description?: ReactNode;
    children?: ReactNode;
    actions?: ReactNode;
    width?: string;
}) => (
    <ModalOverlay isOpen={open} onOpenChange={(o) => !o && onClose()} isDismissable>
        <Modal className={width}>
            <Dialog aria-label={title}>
                <div className="flex max-h-[85dvh] w-full flex-col rounded-xl bg-primary shadow-xl">
                    <div className="flex flex-col gap-1 px-6 pt-6">
                        <h2 className="font-display text-lg font-semibold text-primary">{title}</h2>
                        {description && <p className="text-sm text-tertiary">{description}</p>}
                    </div>
                    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-5">{children}</div>
                    {actions && <div className="flex justify-end gap-3 border-t border-secondary px-6 py-4">{actions}</div>}
                </div>
            </Dialog>
        </Modal>
    </ModalOverlay>
);

/** A labelled select in the locked look (the same native select as Settings). */
export const Select = ({
    label,
    value,
    onChange,
    options,
    hint,
    className,
    disabled,
}: {
    label?: string;
    value: string;
    onChange: (v: string) => void;
    options: { value: string; label: string }[];
    hint?: string;
    className?: string;
    disabled?: boolean;
}) => (
    <NativeSelect
        label={label}
        aria-label={label ?? options.find((o) => o.value === value)?.label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        options={options}
        hint={hint}
        className={cx("min-w-0", className)}
        selectClassName="min-w-0"
    />
);
