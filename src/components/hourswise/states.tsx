"use client";

import type { FC, ReactNode } from "react";
import { AlertCircle, Clock, RefreshCw01, Stars02 } from "@untitledui/icons";
import { EmptyState as UUIEmptyState } from "@/components/application/empty-state/empty-state";
import { LoadingIndicator } from "@/components/application/loading-indicator/loading-indicator";
import { Button } from "@/components/base/buttons/button";
import { cx } from "@/utils/cx";

/**
 * Shared state patterns. Every screen uses these so empty, loading, error,
 * AI unavailable and stale data look and read the same everywhere.
 */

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
    <div className={cx("flex justify-center overflow-hidden py-12", className)}>
        <UUIEmptyState size={size}>
            <UUIEmptyState.Header pattern="circle">
                <UUIEmptyState.FeaturedIcon icon={icon} color="brand" theme="modern" />
            </UUIEmptyState.Header>
            <UUIEmptyState.Content>
                <UUIEmptyState.Title>{title}</UUIEmptyState.Title>
                <UUIEmptyState.Description>{description}</UUIEmptyState.Description>
            </UUIEmptyState.Content>
            {(primaryAction || secondaryAction) && (
                <UUIEmptyState.Footer>
                    {secondaryAction}
                    {primaryAction}
                </UUIEmptyState.Footer>
            )}
        </UUIEmptyState>
    </div>
);

export const PageLoading = ({ label = "Loading" }: { label?: string }) => (
    <div className="flex min-h-80 items-center justify-center" role="status" aria-live="polite">
        <LoadingIndicator type="line-spinner" size="md" label={label} />
    </div>
);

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
    <div className="flex justify-center overflow-hidden py-12" role="alert">
        <UUIEmptyState size="md">
            <UUIEmptyState.Header pattern="circle">
                <UUIEmptyState.FeaturedIcon icon={AlertCircle} color="error" theme="modern" />
            </UUIEmptyState.Header>
            <UUIEmptyState.Content>
                <UUIEmptyState.Title>{title}</UUIEmptyState.Title>
                <UUIEmptyState.Description>{message}</UUIEmptyState.Description>
            </UUIEmptyState.Content>
            {onRetry && (
                <UUIEmptyState.Footer>
                    <Button color="secondary" size="md" iconLeading={RefreshCw01} onClick={onRetry}>
                        {retryLabel}
                    </Button>
                </UUIEmptyState.Footer>
            )}
        </UUIEmptyState>
    </div>
);

/**
 * Shown wherever an AI result would appear but AI failed or is off.
 * SOW rule: the page still works and offers the manual route.
 */
export const AIUnavailableNotice = ({ message, onRetry, manualAction }: { message: string; onRetry?: () => void; manualAction?: ReactNode }) => (
    <div className="flex flex-col gap-3 rounded-xl bg-secondary p-4 ring-1 ring-secondary ring-inset sm:flex-row sm:items-center" role="status">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary text-fg-quaternary ring-1 ring-secondary ring-inset">
            <Stars02 className="size-5" />
        </span>
        <div className="flex-1">
            <p className="text-sm font-semibold text-secondary">AI summary unavailable</p>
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
        {lastUpdated
            ? `${source}, updated ${lastUpdated.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}${isStale ? ", may be outdated" : ""}`
            : `${source}, no data yet`}
    </span>
);
