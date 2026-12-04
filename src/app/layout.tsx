import type { Metadata, Viewport } from "next";
import { Figtree, Instrument_Sans } from "next/font/google";
import { RouteProvider } from "@/providers/router-provider";
import { Theme } from "@/providers/theme";
import "@/styles/globals.css";
import { cx } from "@/utils/cx";

// Brand fonts (Hourswise brand guidelines): Instrument Sans for headings, Figtree for text.
const instrumentSans = Instrument_Sans({
    subsets: ["latin"],
    display: "swap",
    variable: "--font-instrument-sans",
});

const figtree = Figtree({
    subsets: ["latin"],
    display: "swap",
    variable: "--font-figtree",
});

export const metadata: Metadata = {
    title: { default: "Hourswise", template: "%s · Hourswise" },
    description: "Hourswise helps project managers run projects alongside the tools their teams already use.",
};

export const viewport: Viewport = {
    themeColor: "#7f56d9",
    colorScheme: "light",
};

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="en" suppressHydrationWarning>
            <body className={cx(instrumentSans.variable, figtree.variable, "bg-primary antialiased")}>
                <RouteProvider>
                    <Theme>{children}</Theme>
                </RouteProvider>
            </body>
        </html>
    );
}
