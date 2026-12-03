"use client";

import type { ReactNode } from "react";
import {
    BarChartSquare02,
    Folder,
    HelpCircle,
    Home03,
    LogOut01,
    Settings01,
    Users01,
    Zap,
} from "@untitledui/icons";
import { usePathname } from "next/navigation";
import { MobileNavigationHeader } from "@/components/application/app-navigation/base-components/mobile-header";
import { NavItemBase } from "@/components/application/app-navigation/base-components/nav-item";
import { NavList } from "@/components/application/app-navigation/base-components/nav-list";
import type { NavItemType } from "@/components/application/app-navigation/config";
import { Avatar } from "@/components/base/avatar/avatar";
import { HourswiseLogo } from "@/components/hourswise/logo";
import { cx } from "@/utils/cx";

export type ShellUser = { fullName: string | null; email: string };
export type ShellCompany = { name: string; role: "admin" | "member" };

/** Company level navigation. Project level navigation lives inside each project. */
export const companyNav: NavItemType[] = [
    { label: "Home", href: "/home", icon: Home03 },
    { label: "Projects", href: "/projects", icon: Folder },
    { label: "Team", href: "/team", icon: Users01 },
    { label: "Reports", href: "/reports", icon: BarChartSquare02 },
    { label: "Integrations", href: "/integrations", icon: Zap },
];

const footerNav: NavItemType[] = [
    { label: "Help", href: "/help", icon: HelpCircle },
    { label: "Settings", href: "/settings", icon: Settings01 },
];

export const initialsOf = (name: string | null, email: string) => {
    const source = name?.trim() || email;
    const parts = source.split(/[\s@._-]+/).filter(Boolean);
    return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
};

const SIDEBAR_WIDTH = 280;

type AppShellProps = {
    user: ShellUser;
    company: ShellCompany;
    children: ReactNode;
    /** Server action that signs the user out. */
    onSignOut?: () => void | Promise<void>;
    /** Override the active item (used by the design review gallery). */
    activeUrl?: string;
};

export const AppShell = ({ user, company, children, onSignOut, activeUrl }: AppShellProps) => {
    const pathname = usePathname();
    const current = activeUrl ?? "/" + (pathname.split("/")[1] ?? "");

    const sidebar = (
        <aside
            style={{ "--width": `${SIDEBAR_WIDTH}px` } as React.CSSProperties}
            className="flex h-full w-full max-w-full flex-col justify-between overflow-auto border-secondary bg-primary pt-4 md:border-r lg:w-(--width) lg:pt-5"
        >
            <div className="flex flex-col gap-5 px-4 lg:px-5">
                <HourswiseLogo />

                <div className="flex items-center gap-3 rounded-lg bg-secondary px-3 py-2 ring-1 ring-secondary ring-inset">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-sm font-semibold text-secondary ring-1 ring-secondary ring-inset">
                        {company.name.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-primary">{company.name}</p>
                        <p className="text-xs text-tertiary">{company.role === "admin" ? "Admin" : "Member"}</p>
                    </div>
                </div>
            </div>

            <NavList activeUrl={current} items={companyNav} />

            <div className="mt-auto flex flex-col gap-4 px-4 py-4 lg:px-5 lg:py-5">
                <ul className="flex flex-col">
                    {footerNav.map((item) => (
                        <li key={item.label} className="py-px">
                            <NavItemBase icon={item.icon} href={item.href} type="link" current={item.href === current}>
                                {item.label}
                            </NavItemBase>
                        </li>
                    ))}
                </ul>

                <div className="flex items-center gap-3 border-t border-secondary pt-5">
                    <Avatar size="md" initials={initialsOf(user.fullName, user.email)} alt={user.fullName ?? user.email} />
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-primary">{user.fullName || "Your account"}</p>
                        <p className="truncate text-sm text-tertiary">{user.email}</p>
                    </div>
                    {onSignOut && (
                        <form action={onSignOut}>
                            <button
                                type="submit"
                                aria-label="Log out"
                                className="flex rounded-md p-1.5 text-fg-quaternary outline-focus-ring transition hover:bg-primary_hover hover:text-fg-quaternary_hover focus-visible:outline-2"
                            >
                                <LogOut01 className="size-5" />
                            </button>
                        </form>
                    )}
                </div>
            </div>
        </aside>
    );

    return (
        <div className="flex min-h-dvh flex-col bg-primary lg:flex-row">
            <MobileNavigationHeader logo={<HourswiseLogo />}>{sidebar}</MobileNavigationHeader>
            <div className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:flex">{sidebar}</div>
            <div style={{ paddingLeft: SIDEBAR_WIDTH }} className="invisible hidden lg:sticky lg:top-0 lg:block" />
            <main className="min-w-0 flex-1 bg-primary">{children}</main>
        </div>
    );
};

/** Standard page frame: header with title, description and actions, then content. */
export const PageFrame = ({
    title,
    description,
    actions,
    children,
    className,
}: {
    title: string;
    description?: string;
    actions?: ReactNode;
    children: ReactNode;
    className?: string;
}) => (
    <div className={cx("flex flex-col gap-8 px-4 pt-8 pb-12 lg:px-8 lg:pt-12", className)}>
        <header className="flex flex-col gap-4 border-b border-secondary pb-5 md:flex-row md:items-start md:justify-between">
            <div className="flex flex-col gap-1">
                <h1 className="text-display-xs font-semibold text-primary">{title}</h1>
                {description && <p className="text-md text-tertiary">{description}</p>}
            </div>
            {actions && <div className="flex shrink-0 gap-3">{actions}</div>}
        </header>
        {children}
    </div>
);
