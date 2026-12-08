/**
 * Numbers AI wrote that it wasn't given. AI wording must never add a number (product rule: AI is assistive and
 * invents nothing). Dates in the input count by their parts, since AI may write "7 January" for 2027-01-07.
 */
const numbers = (text: string) => (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(/^0+(?=\d)/, "").replace(",", "."));

export function strayNumbers(output: string, input: string): string[] {
    const known = new Set(numbers(input));
    for (const d of input.match(/\d{4}-\d{2}-\d{2}/g) ?? []) for (const part of d.split("-")) known.add(part.replace(/^0+(?=\d)/, ""));
    return [...new Set(numbers(output).filter((n) => !known.has(n) && !known.has(n.replace(/\.0+$/, ""))))];
}

/**
 * AI text shown as plain text (portal, emails, textareas): Markdown emphasis and headings are removed so no stray
 * asterisks reach the reader. List dashes at the start of a line stay as written.
 */
export const plainText = (text: string) =>
    text
        .replace(/\*\*(.+?)\*\*/g, "$1")
        .replace(/__(.+?)__/g, "$1")
        .replace(/^#{1,6}\s+/gm, "")
        .trim();
