"use client";

import { type FC, type ReactNode, useCallback, useState } from "react";
import {
    BarChartSquare02,
    Building07,
    CalendarDate,
    CheckDone01,
    ChevronLeftDouble,
    ChevronRightDouble,
    ChevronSelectorVertical,
    Folder,
    Home03,
    LogOut01,
    Plus,
    SearchMd,
    Settings01,
    Users01,
} from "@untitledui/icons";
import { usePathname } from "next/navigation";
import { Button as AriaButton } from "react-aria-components";
import { MobileNavigationHeader } from "@/components/application/app-navigation/base-components/mobile-header";
import { Dropdown } from "@/components/base/dropdown/dropdown";
import { HourswiseLogo, HourswiseMark } from "@/components/hourswise/logo";
import { type ShellNotification, ShellProvider } from "@/components/hourswise/shell-context";
import { SIDEBAR_COOKIE } from "@/components/hourswise/sidebar-cookie";
import { TopBarTools } from "@/components/hourswise/top-bar-tools";
import { cx } from "@/utils/cx";

/**
 * Hourswise app shell, direction A ("calm canvas"):
 * the sidebar sits on a soft grey canvas and every page is one white sheet floating on it.
 * The sidebar collapses to icons; the choice is remembered in a cookie so the server
 * renders it correctly on the next visit (no flicker).
 */

export type ShellUser = { fullName: string | null; email: string };
export type ShellCompany = {
    name: string;
    role: "admin" | "member" | "leadership";
    logoUrl?: string | null;
    canCreateProjects?: boolean;
    /** A Team Member who is PM of at least one project sees the PM set (Product Definition 6). */
    isPm?: boolean;
};

/** Every workspace and client portal the person belongs to (M01.03.S3). */
export type ShellMembership = { id: string; name: string; kind: "internal" | "client"; detail: string; unread: number; current: boolean };
export type ShellProject = { id: string; name: string };

/** "pm" is a Team Member who leads at least one project. */
type Audience = ShellCompany["role"] | "pm";
type NavItem = { label: string; href: string; icon: FC<{ className?: string }>; roles: Audience[] };

/**
 * Sidebar per role (Product Definition 6). Help lives in the top bar (?), integrations will
 * live under Settings once built. Team Members are workspace "member"s who manage no project;
 * a member who is PM of a project also sees Clients, People and Reports (Spec A M03).
 */
export const companyNav: NavItem[] = [
    { label: "Home", href: "/home", icon: Home03, roles: ["admin", "member", "pm", "leadership"] },
    { label: "My work", href: "/my-work", icon: CheckDone01, roles: ["admin", "member", "pm"] },
    { label: "Projects", href: "/projects", icon: Folder, roles: ["admin", "member", "pm", "leadership"] },
    { label: "Clients", href: "/clients", icon: Building07, roles: ["admin", "pm", "leadership"] },
    { label: "People", href: "/people", icon: Users01, roles: ["admin", "pm", "leadership"] },
    { label: "Reports", href: "/reports", icon: BarChartSquare02, roles: ["admin", "pm", "leadership"] },
];

const footerNav: NavItem[] = [{ label: "Settings", href: "/settings", icon: Settings01, roles: ["admin"] }];

export const audienceOf = (company: Pick<ShellCompany, "role" | "isPm">): Audience => (company.role === "member" && company.isPm ? "pm" : company.role);

export const navFor = (items: NavItem[], company: Pick<ShellCompany, "role" | "isPm">) => items.filter((i) => i.roles.includes(audienceOf(company)));

export const initialsOf = (name: string | null, email: string) => {
    const source = name?.trim() || email;
    const parts = source.split(/[\s@._-]+/).filter(Boolean);
    return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
};

type AppShellProps = {
    user: ShellUser;
    company: ShellCompany;
    projects?: ShellProject[];
    children: ReactNode;
    /** Server action that signs the user out. */
    onSignOut?: () => void | Promise<void>;
    /** Read from the sidebar cookie on the server. */
    initialCollapsed?: boolean;
    /** Override the active item (design review gallery). */
    activeUrl?: string;
    /** Rewrite nav links (design review gallery). */
    hrefFor?: (href: string) => string;
    /** The bell's inbox, newest first. */
    notifications?: ShellNotification[];
    unreadNotifications?: number;
    onMarkNotificationsRead?: (ids: string[] | "all") => Promise<void>;
    supportEmail?: string | null;
    /** Workspaces and client portals for the switcher; hidden with one membership. */
    memberships?: ShellMembership[];
    onSwitchWorkspace?: (companyId: string) => Promise<void>;
};

/** Tooltip that appears to the right of a collapsed sidebar item. */
const RailTip = ({ label, show }: { label: string; show: boolean }) =>
    show ? (
        <span className="pointer-events-none absolute top-1/2 left-full z-50 ml-3 -translate-y-1/2 rounded-md bg-primary-solid px-2 py-1 text-xs font-medium whitespace-nowrap text-white opacity-0 shadow-lg transition group-hover:opacity-100 group-focus-visible:opacity-100">
            {label}
        </span>
    ) : null;

const NavLink = ({ item, active, collapsed, href }: { item: NavItem; active: boolean; collapsed: boolean; href: string }) => (
    <a
        href={href}
        aria-current={active ? "page" : undefined}
        aria-label={collapsed ? item.label : undefined}
        className={cx(
            "group relative flex items-center gap-2.5 rounded-lg py-1.5 text-sm font-medium outline-focus-ring transition focus-visible:outline-2",
            collapsed ? "justify-center px-0" : "px-2.5",
            active ? "bg-primary text-primary shadow-xs ring-1 ring-secondary" : "text-tertiary hover:bg-primary_hover hover:text-secondary",
        )}
    >
        <item.icon className={cx("size-[18px] shrink-0", active ? "text-fg-brand-primary" : "text-fg-quaternary group-hover:text-fg-tertiary")} />
        {!collapsed && <span className="truncate">{item.label}</span>}
        <RailTip label={item.label} show={collapsed} />
    </a>
);

const WorkspaceMark = ({ company }: { company: ShellCompany }) =>
    company.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={company.logoUrl} alt="" className="size-7 shrink-0 rounded-md bg-primary object-contain ring-1 ring-secondary" />
    ) : (
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-brand-solid font-display text-xs font-semibold text-white">
            {company.name.slice(0, 1).toUpperCase()}
        </span>
    );

const WorkspaceSwitcher = ({
    company,
    memberships = [],
    onSwitch,
    collapsed,
}: {
    company: ShellCompany;
    memberships?: ShellMembership[];
    onSwitch?: (companyId: string) => Promise<void>;
    collapsed: boolean;
}) => {
    const othersUnread = memberships.some((m) => !m.current && m.unread > 0);
    const base = cx(
        "group relative mb-3 flex w-full items-center gap-2.5 rounded-lg py-1.5 text-left outline-focus-ring transition focus-visible:outline-2",
        collapsed ? "justify-center px-0" : "px-2",
    );
    const label = (
        <>
            <WorkspaceMark company={company} />
            {!collapsed && <span className="min-w-0 flex-1 truncate text-sm font-semibold text-primary">{company.name}</span>}
        </>
    );

    // One membership: no switcher (M01.03.S3).
    if (memberships.length < 2 || !onSwitch) {
        return (
            <div className={base} aria-label={collapsed ? company.name : undefined}>
                {label}
                <RailTip label={company.name} show={collapsed} />
            </div>
        );
    }

    return (
        <Dropdown.Root>
            <AriaButton className={cx(base, "hover:bg-primary_hover pressed:bg-primary_hover")} aria-label={`${company.name}, switch workspace`}>
                {label}
                {!collapsed && <ChevronSelectorVertical className="size-4 text-fg-quaternary" />}
                {othersUnread && (
                    <span className="absolute top-1 left-6 size-2 rounded-full bg-brand-solid ring-2 ring-secondary" aria-label="Unread in another workspace" />
                )}
                <RailTip label={company.name} show={collapsed} />
            </AriaButton>
            <Dropdown.Popover placement={collapsed ? "right top" : "bottom start"} className="w-72">
                <Dropdown.Menu
                    onAction={(key) => {
                        const id = String(key);
                        if (id === "create") return;
                        const target = memberships.find((m) => m.id === id);
                        if (target && !target.current) void onSwitch(target.id);
                    }}
                    selectionMode="single"
                    selectedKeys={memberships.filter((m) => m.current).map((m) => m.id)}
                >
                    <Dropdown.Section>
                        <Dropdown.SectionHeader className="px-4 pt-2 pb-1 text-xs font-semibold text-quaternary">Your workspaces</Dropdown.SectionHeader>
                        {memberships.map((m) => (
                            <Dropdown.Item key={m.id} id={m.id} textValue={m.name} addon={m.unread > 0 && !m.current ? `${m.unread} new` : undefined}>
                                <span className="flex min-w-0 flex-col">
                                    <span className="truncate text-sm font-semibold text-secondary">{m.name}</span>
                                    <span className="truncate text-xs text-tertiary">{m.detail}</span>
                                </span>
                            </Dropdown.Item>
                        ))}
                    </Dropdown.Section>
                    <Dropdown.Separator />
                    <Dropdown.Item id="create" href="/welcome?new=1" label="Create a workspace" icon={Plus} />
                </Dropdown.Menu>
            </Dropdown.Popover>
        </Dropdown.Root>
    );
};

const Sidebar = ({
    user,
    company,
    projects,
    currentPath,
    current,
    collapsed,
    onToggle,
    onSignOut,
    hrefFor,
    isMobile = false,
    memberships,
    onSwitchWorkspace,
}: {
    user: ShellUser;
    company: ShellCompany;
    memberships?: ShellMembership[];
    onSwitchWorkspace?: (companyId: string) => Promise<void>;
    projects: ShellProject[];
    currentPath: string;
    current: string;
    collapsed: boolean;
    onToggle?: () => void;
    onSignOut?: () => void | Promise<void>;
    hrefFor: (href: string) => string;
    isMobile?: boolean;
}) => (
    <aside
        className={cx(
            "flex h-full flex-col bg-secondary pt-6 pb-4 transition-[width] duration-200 ease-out",
            isMobile ? "w-full px-3" : collapsed ? "w-[68px] px-3" : "w-64 px-3",
        )}
    >
        {/* Logo */}
        <div className={cx("flex h-8 items-center pb-5", collapsed ? "justify-center" : "px-2.5")}>
            {collapsed ? <HourswiseMark className="h-[20px]" /> : <HourswiseLogo className="h-[22px]" />}
        </div>

        {/* Workspace, and the switcher when the person has more than one (M01.03.S3) */}
        <WorkspaceSwitcher company={company} memberships={memberships} onSwitch={onSwitchWorkspace} collapsed={collapsed} />

        {/* Search */}
        <button
            className={cx(
                "group relative mb-4 flex items-center gap-2 rounded-lg border border-secondary bg-primary py-1.5 text-sm text-quaternary shadow-xs outline-focus-ring transition hover:border-primary focus-visible:outline-2",
                collapsed ? "justify-center px-0" : "px-2.5",
            )}
            aria-label="Search"
        >
            <SearchMd className="size-4 shrink-0" />
            {!collapsed && (
                <>
                    <span className="flex-1 text-left">Search</span>
                    <kbd className="rounded border border-secondary px-1.5 font-body text-[11px] text-quaternary">⌘K</kbd>
                </>
            )}
            <RailTip label="Search  ⌘K" show={collapsed} />
        </button>

        <nav className="flex flex-col gap-0.5" aria-label="Main">
            {navFor(companyNav, company).map((item) => (
                <NavLink key={item.href} item={item} active={item.href === current} collapsed={collapsed} href={hrefFor(item.href)} />
            ))}
        </nav>

        {/* Projects section */}
        {!collapsed ? (
            <div className="mt-7 flex min-h-0 flex-col">
                <div className="flex items-center justify-between px-2.5">
                    <span className="text-xs font-medium text-quaternary">Projects</span>
                    {company.canCreateProjects !== false && (
                        <a
                            href={hrefFor("/projects/new")}
                            aria-label="New project"
                            className="rounded p-0.5 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-tertiary"
                        >
                            <Plus className="size-4" />
                        </a>
                    )}
                </div>
                {projects.length === 0 ? (
                    <p className="mt-2 px-2.5 text-xs leading-5 text-quaternary">Your projects will be listed here.</p>
                ) : (
                    <ul className="mt-1.5 flex flex-col gap-0.5 overflow-y-auto">
                        {projects.slice(0, 12).map((p) => {
                            const href = `/projects/${p.id}`;
                            const active = currentPath.startsWith(href);
                            return (
                                <li key={p.id}>
                                    <a
                                        href={hrefFor(href)}
                                        aria-current={active ? "page" : undefined}
                                        className={cx(
                                            "flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition",
                                            active
                                                ? "bg-primary font-medium text-primary shadow-xs ring-1 ring-secondary"
                                                : "text-tertiary hover:bg-primary_hover hover:text-secondary",
                                        )}
                                    >
                                        <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-tertiary font-display text-[10px] font-semibold text-secondary">
                                            {p.name.slice(0, 1).toUpperCase()}
                                        </span>
                                        <span className="truncate">{p.name}</span>
                                    </a>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        ) : (
            <div className="mt-5 flex flex-col items-center gap-1 border-t border-secondary pt-4">
                {projects.slice(0, 6).map((p) => (
                    <a
                        key={p.id}
                        href={hrefFor(`/projects/${p.id}`)}
                        aria-label={p.name}
                        className="group relative rounded-lg p-1.5 transition hover:bg-primary_hover"
                    >
                        <span className="flex size-6 items-center justify-center rounded-md bg-tertiary font-display text-[11px] font-semibold text-secondary">
                            {p.name.slice(0, 1).toUpperCase()}
                        </span>
                        <RailTip label={p.name} show />
                    </a>
                ))}
                {company.canCreateProjects !== false && (
                    <a
                        href={hrefFor("/projects/new")}
                        aria-label="New project"
                        className="group relative rounded-lg p-1.5 text-fg-quaternary transition hover:bg-primary_hover"
                    >
                        <Plus className="size-[18px]" />
                        <RailTip label="New project" show />
                    </a>
                )}
            </div>
        )}

        {/* Footer */}
        <div className="mt-auto flex flex-col gap-0.5">
            {navFor(footerNav, company).map((item) => (
                <NavLink key={item.href} item={item} active={item.href === current} collapsed={collapsed} href={hrefFor(item.href)} />
            ))}

            {!isMobile && onToggle && (
                <button
                    onClick={onToggle}
                    aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                    className={cx(
                        "group relative flex items-center gap-2.5 rounded-lg py-1.5 text-sm font-medium text-tertiary outline-focus-ring transition hover:bg-primary_hover focus-visible:outline-2",
                        collapsed ? "justify-center px-0" : "px-2.5",
                    )}
                >
                    {collapsed ? (
                        <ChevronRightDouble className="size-[18px] text-fg-quaternary" />
                    ) : (
                        <ChevronLeftDouble className="size-[18px] text-fg-quaternary" />
                    )}
                    {!collapsed && "Collapse"}
                    <RailTip label="Expand sidebar" show={collapsed} />
                </button>
            )}

            <div className={cx("mt-3 flex items-center gap-2.5 rounded-lg py-2", collapsed ? "justify-center px-0" : "px-2")}>
                <span
                    className="flex size-8 shrink-0 items-center justify-center rounded-full bg-tertiary text-xs font-semibold text-secondary"
                    title={collapsed ? (user.fullName ?? user.email) : undefined}
                >
                    {initialsOf(user.fullName, user.email)}
                </span>
                {!collapsed && (
                    <>
                        <Dropdown.Root>
                            <AriaButton
                                className="min-w-0 flex-1 rounded-md text-left outline-focus-ring transition hover:opacity-80 focus-visible:outline-2"
                                aria-label="Account menu"
                            >
                                <p className="truncate text-sm font-semibold text-primary">{user.fullName || "Your account"}</p>
                                <p className="truncate text-xs text-tertiary">{user.email}</p>
                            </AriaButton>
                            <Dropdown.Popover placement="top start" className="w-60">
                                <Dropdown.Menu>
                                    <Dropdown.Item
                                        id="availability"
                                        href={hrefFor ? hrefFor("/my-availability") : "/my-availability"}
                                        label="My availability and leave"
                                        icon={CalendarDate}
                                    />
                                    <Dropdown.Item
                                        id="leave"
                                        href={hrefFor ? hrefFor("/leave-workspace") : "/leave-workspace"}
                                        label={`Leave ${company.name}`}
                                        icon={LogOut01}
                                    />
                                </Dropdown.Menu>
                            </Dropdown.Popover>
                        </Dropdown.Root>
                        {onSignOut && (
                            <form action={onSignOut}>
                                <button
                                    type="submit"
                                    aria-label="Log out"
                                    className="flex rounded-md p-1.5 text-fg-quaternary outline-focus-ring transition hover:bg-primary_hover hover:text-fg-quaternary_hover focus-visible:outline-2"
                                >
                                    <LogOut01 className="size-4" />
                                </button>
                            </form>
                        )}
                    </>
                )}
            </div>
        </div>
    </aside>
);

export const AppShell = ({
    user,
    company,
    projects = [],
    children,
    onSignOut,
    initialCollapsed = false,
    activeUrl,
    hrefFor = (h) => h,
    notifications = [],
    unreadNotifications = 0,
    onMarkNotificationsRead,
    supportEmail = null,
    memberships = [],
    onSwitchWorkspace,
}: AppShellProps) => {
    const pathname = usePathname();
    const current = activeUrl ?? "/" + (pathname.split("/")[1] ?? "");
    const [collapsed, setCollapsed] = useState(initialCollapsed);

    const toggle = useCallback(() => {
        setCollapsed((prev) => {
            const next = !prev;
            document.cookie = `${SIDEBAR_COOKIE}=${next ? "collapsed" : "expanded"}; path=/; max-age=31536000; samesite=lax`;
            return next;
        });
    }, []);

    const shared = { user, company, projects, currentPath: pathname, current, onSignOut, hrefFor, memberships, onSwitchWorkspace };

    return (
        <ShellProvider
            value={{
                notifications,
                unread: unreadNotifications,
                onMarkRead: onMarkNotificationsRead,
                supportEmail,
                workspaceName: company.name,
                canRequestUpgrade: company.role === "admin" || !!company.isPm,
                hrefFor,
            }}
        >
            <div className="flex min-h-dvh flex-col bg-secondary lg:flex-row">
                <MobileNavigationHeader logo={<HourswiseLogo className="h-5" />}>
                    <Sidebar {...shared} collapsed={false} isMobile />
                </MobileNavigationHeader>

                <div className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:shrink-0">
                    <Sidebar {...shared} collapsed={collapsed} onToggle={toggle} />
                </div>

                <main className="min-w-0 flex-1 lg:py-2 lg:pr-2">
                    <div className="min-h-[calc(100dvh-64px)] bg-primary lg:min-h-[calc(100dvh-16px)] lg:rounded-xl lg:border lg:border-secondary lg:shadow-xs">
                        {children}
                    </div>
                </main>
            </div>
        </ShellProvider>
    );
};

/**
 * Standard page frame inside the white sheet: a slim top bar (page name and actions),
 * then the page heading and content.
 */
export const PageFrame = ({
    title,
    description,
    actions,
    children,
    hideHeading = false,
    className,
}: {
    title: string;
    description?: string;
    actions?: ReactNode;
    children: ReactNode;
    /** Hide the large heading (pages that design their own hero, like Home). */
    hideHeading?: boolean;
    className?: string;
}) => (
    <>
        <header className="flex h-14 items-center justify-between gap-4 border-b border-secondary px-4 lg:px-8">
            <span className="text-sm font-medium text-tertiary">{title}</span>
            <div className="flex shrink-0 items-center gap-2">
                {actions}
                <TopBarTools />
            </div>
        </header>
        <div className={cx("mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 pt-10 pb-16 lg:px-8", className)}>
            {!hideHeading && (
                <div className="flex hw-rise flex-col gap-1.5">
                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">{title}</h1>
                    {description && <p className="max-w-2xl text-md text-tertiary">{description}</p>}
                </div>
            )}
            {children}
        </div>
    </>
);
