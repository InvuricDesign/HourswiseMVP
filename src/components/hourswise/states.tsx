"use client";

import type { FC, ReactNode } from "react";
import { AlertCircle, Clock, RefreshCw01, Stars02 } from "@untitledui/icons";
import { LoadingIndicator } from "@/components/application/loading-indicator/loading-indicator";
import { Button } from "@/components/base/buttons/button";
import { LocalTime } from "@/components/hourswise/local-time";
import { DAY_MEDIUM, TIME } from "@/lib/dates";
import { cx } from "@/utils/cx";

/**
 * Shared state patterns. Every screen uses these so empty, loading, error,
 * AI unavailable and stale data look and read the same everywhere.
 */

/** Shared layout for simple centred states: icon tile, title, message, actions. */
const CentredState = ({
    icon: Icon,
    tone = "brand",
    title,
    description,
    actions,
    size = "lg",
    className,
    role,
}: {
    icon: FC<{ className?: string }>;
    tone?: "brand" | "error";
    title: string;
    description: string;
    actions?: ReactNode;
    size?: "sm" | "md" | "lg";
    className?: string;
    role?: string;
}) => (
    <div className={cx("flex hw-rise justify-center", size === "lg" ? "py-20" : size === "md" ? "py-14" : "py-8", className)} role={role}>
        <div className="flex max-w-md flex-col items-center gap-5 text-center">
            <span
                className={cx(
                    "flex size-12 items-center justify-center rounded-xl bg-primary shadow-md ring-1 ring-secondary",
                    tone === "error" ? "text-fg-error-primary" : "text-fg-brand-primary",
                )}
            >
                <Icon className="size-6" />
            </span>
            <div className="flex flex-col gap-1.5">
                <h2 className={cx("font-display font-semibold text-primary", size === "sm" ? "text-md" : "text-xl")}>{title}</h2>
                <p className="text-md text-tertiary">{description}</p>
            </div>
            {actions && <div className="flex flex-wrap items-center justify-center gap-3">{actions}</div>}
        </div>
    </div>
);

/** First time / nothing here yet. Always says what goes here and gives the next step. */
export const EmptyState = ({
    icon,
    title,
    description,
    primaryAction,
    secondaryAction,
    size = "lg",
    className,
}: {
    icon: FC<{ className?: string }>;
    title: string;
    description: string;
    primaryAction?: ReactNode;
    secondaryAction?: ReactNode;
    size?: "sm" | "md" | "lg";
    className?: string;
}) => (
    <CentredState
        icon={icon}
        title={title}
        description={description}
        size={size}
        className={className}
        actions={
            primaryAction || secondaryAction ? (
                <>
                    {secondaryAction}
                    {primaryAction}
                </>
            ) : undefined
        }
    />
);

/** Skeleton loading: the shape of the page, shimmering, instead of a spinner. */
export const PageLoading = ({ label = "Loading" }: { label?: string }) => (
    <div className="flex flex-col gap-4 py-6" role="status" aria-live="polite" aria-label={label}>
        <span className="h-3 w-40 animate-pulse rounded-full bg-secondary" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[0, 1, 2].map((i) => (
                <div key={i} className="flex animate-pulse flex-col gap-3 rounded-xl border border-secondary p-4">
                    <span className="h-2.5 w-24 rounded-full bg-secondary" />
                    <span className="h-2 w-full rounded-full bg-secondary" />
                    <span className="h-2 w-2/3 rounded-full bg-secondary" />
                </div>
            ))}
        </div>
        <span className="sr-only">{label}</span>
    </div>
);

/** Small inline spinner for buttons and inline waits. */
export const InlineSpinner = ({ label }: { label?: string }) => <LoadingIndicator type="line-simple" size="sm" label={label} />;

/** Something failed. Plain message plus a retry, never a dead end. */
export const ErrorState = ({
    title = "We couldn't load this",
    message,
    onRetry,
    retryLabel = "Try again",
}: {
    title?: string;
    message: string;
    onRetry?: () => void;
    retryLabel?: string;
}) => (
    <CentredState
        icon={AlertCircle}
        tone="error"
        size="md"
        role="alert"
        title={title}
        description={message}
        actions={
            onRetry ? (
                <Button color="secondary" size="md" iconLeading={RefreshCw01} onClick={onRetry}>
                    {retryLabel}
                </Button>
            ) : undefined
        }
    />
);

/**
 * Shown wherever an AI result would appear but AI failed or is off.
 * SOW rule: the page still works and offers the manual route.
 */
export const AIUnavailableNotice = ({
    title = "AI unavailable",
    message,
    onRetry,
    manualAction,
}: {
    title?: string;
    message: string;
    onRetry?: () => void;
    manualAction?: ReactNode;
}) => (
    <div className="flex flex-col gap-3 rounded-xl bg-secondary p-4 ring-1 ring-secondary ring-inset sm:flex-row sm:items-center" role="status">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary text-fg-quaternary ring-1 ring-secondary ring-inset">
            <Stars02 className="size-5" />
        </span>
        <div className="flex-1">
            <p className="text-sm font-semibold text-secondary">{title}</p>
            <p className="text-sm text-tertiary">{message}</p>
        </div>
        <div className="flex gap-2">
            {onRetry && (
                <Button color="tertiary" size="sm" onClick={onRetry}>
                    Retry
                </Button>
            )}
            {manualAction}
        </div>
    </div>
);

/**
 * Marks data that may be outdated. SOW rule: missing or stale information is
 * labelled, never shown as current.
 */
export const DataFreshness = ({ source, lastUpdated, isStale }: { source: string; lastUpdated: Date | null; isStale: boolean }) => (
    <span className={cx("inline-flex items-center gap-1.5 text-xs", isStale ? "font-medium text-warning-primary" : "text-tertiary")}>
        <Clock className="size-3.5" />
        {lastUpdated ? (
            <span>
                {source}, updated <LocalTime iso={lastUpdated} options={{ ...DAY_MEDIUM, ...TIME }} />
                {isStale ? ", may be outdated" : ""}
            </span>
        ) : (
            `${source}, no data yet`
        )}
    </span>
);
