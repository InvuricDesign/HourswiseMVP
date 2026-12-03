import { cx } from "@/utils/cx";

/**
 * Placeholder Hourswise wordmark built from design tokens.
 * Replace with the real logo files when they are ready (one component to change).
 */
export const HourswiseLogo = ({ className, showWordmark = true }: { className?: string; showWordmark?: boolean }) => (
    <div className={cx("flex items-center gap-2", className)} aria-label="Hourswise">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-solid text-white shadow-xs">
            <svg viewBox="0 0 24 24" fill="none" className="size-5" aria-hidden="true">
                <circle cx="12" cy="12" r="8.25" stroke="currentColor" strokeWidth="1.75" />
                <path d="M12 7.5V12l3 2" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        </span>
        {showWordmark && <span className="text-lg font-semibold text-primary">Hourswise</span>}
    </div>
);
