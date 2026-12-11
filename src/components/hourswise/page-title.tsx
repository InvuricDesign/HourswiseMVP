import type { ReactNode } from "react";
import { cx } from "@/utils/cx";

/** The page heading of the locked look: Instrument Sans, 28px, semibold, tight tracking. One place, so every page stays in step. */
export const PageTitle = ({ children, className }: { children: ReactNode; className?: string }) => (
    <h1 className={cx("font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary", className)}>{children}</h1>
);
