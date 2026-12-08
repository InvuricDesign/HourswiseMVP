/** Currencies offered for a project budget (M05.01). Codes are ISO 4217. */
export const CURRENCIES = [
    { code: "USD", name: "US dollar", symbol: "$" },
    { code: "EUR", name: "Euro", symbol: "€" },
    { code: "GBP", name: "British pound", symbol: "£" },
    { code: "INR", name: "Indian rupee", symbol: "₹" },
    { code: "AUD", name: "Australian dollar", symbol: "A$" },
    { code: "CAD", name: "Canadian dollar", symbol: "C$" },
    { code: "SGD", name: "Singapore dollar", symbol: "S$" },
    { code: "AED", name: "UAE dirham", symbol: "AED " },
    { code: "NZD", name: "New Zealand dollar", symbol: "NZ$" },
    { code: "CHF", name: "Swiss franc", symbol: "CHF " },
    { code: "JPY", name: "Japanese yen", symbol: "¥" },
    { code: "ZAR", name: "South African rand", symbol: "R " },
] as const;

export type CurrencyCode = (typeof CURRENCIES)[number]["code"];
const CODES = new Set<string>(CURRENCIES.map((c) => c.code));
export const isCurrency = (code: unknown): code is CurrencyCode => typeof code === "string" && CODES.has(code);

/** A sensible default from the workspace country. */
const BY_COUNTRY: Record<string, CurrencyCode> = {
    US: "USD",
    IN: "INR",
    GB: "GBP",
    AU: "AUD",
    CA: "CAD",
    SG: "SGD",
    AE: "AED",
    NZ: "NZD",
    CH: "CHF",
    JP: "JPY",
    ZA: "ZAR",
    DE: "EUR",
    FR: "EUR",
    NL: "EUR",
    IE: "EUR",
    ES: "EUR",
    IT: "EUR",
    BE: "EUR",
    AT: "EUR",
    FI: "EUR",
    PT: "EUR",
};
export const currencyForCountry = (country: string | null | undefined): CurrencyCode => (country && BY_COUNTRY[country]) || "USD";

/** "₹4,80,000" style is left to the browser locale; this keeps it plain: "INR 480,000". */
export function formatMoney(amount: number | null, currency: string | null): string | null {
    if (amount === null || amount === undefined) return null;
    try {
        return new Intl.NumberFormat("en", { style: "currency", currency: currency ?? "USD", maximumFractionDigits: 2 }).format(amount);
    } catch {
        return `${currency ?? ""} ${amount.toLocaleString("en")}`.trim();
    }
}
