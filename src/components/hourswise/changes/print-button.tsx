"use client";

import { Printer } from "@untitledui/icons";

/** Opens the browser's print dialog, where Save as PDF is one of the choices. */
export const PrintButton = () => (
    <button
        type="button"
        onClick={() => window.print()}
        className="inline-flex items-center gap-1.5 rounded-lg bg-brand-solid px-3 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-solid_hover"
    >
        <Printer className="size-4" /> Save as PDF
    </button>
);
