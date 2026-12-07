import { isIP } from "node:net";

/** Pure rules for reading public websites (Spec A, M01.08.S2). The fetching itself is an adapter. */

/** True for addresses that must never be fetched: private, loopback, link local, carrier grade, multicast, reserved. */
export function isPrivateAddress(ip: string): boolean {
    if (isIP(ip) === 4) {
        const [a, b] = ip.split(".").map(Number);
        return (
            a === 0 ||
            a === 10 ||
            a === 127 ||
            (a === 100 && b >= 64 && b <= 127) ||
            (a === 169 && b === 254) ||
            (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168) ||
            (a === 192 && b === 0) ||
            (a === 198 && (b === 18 || b === 19)) ||
            a >= 224
        );
    }
    const v6 = ip.toLowerCase();
    if (v6 === "::" || v6 === "::1") return true;
    if (v6.startsWith("::ffff:")) return isPrivateAddress(v6.slice(7));
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v6);
}

const decodeEntities = (s: string) =>
    s
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

const attr = (tag: string, name: string) => tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, "i"))?.[1] ?? null;

/** Plain text of an HTML page, with its title, description and a likely logo. */
export function extractPage(html: string, base: URL) {
    const title = decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? "") || null;
    const metas = html.match(/<meta\b[^>]*>/gi) ?? [];
    const meta = (key: string) => {
        const tag = metas.find((m) => new RegExp(`(name|property)\\s*=\\s*["']${key}["']`, "i").test(m));
        return tag ? attr(tag, "content") : null;
    };
    const links = html.match(/<link\b[^>]*>/gi) ?? [];
    const iconTag = links.find((l) => /rel\s*=\s*["'][^"']*apple-touch-icon/i.test(l)) ?? links.find((l) => /rel\s*=\s*["'](shortcut )?icon["']/i.test(l));
    const logoRaw = meta("og:logo") ?? (iconTag ? attr(iconTag, "href") : null) ?? meta("og:image");
    let logoUrl: string | null = null;
    try {
        if (logoRaw) {
            const u = new URL(logoRaw, base);
            if (u.protocol === "https:") logoUrl = u.toString();
        }
    } catch {
        logoUrl = null;
    }
    const aboutHref = (html.match(/<a\b[^>]*href\s*=\s*["']([^"'#]*about[^"'#]*)["']/i)?.[1] ?? null) as string | null;
    const text = decodeEntities(
        html
            .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ")
            .replace(/<!--[\s\S]*?-->/g, " ")
            .replace(/<[^>]+>/g, " "),
    )
        .replace(/\s+/g, " ")
        .trim();
    const extra = [meta("og:site_name") && `Site name: ${meta("og:site_name")}`, meta("description") && `Description: ${meta("description")}`]
        .filter(Boolean)
        .join("\n");
    return { title, text: extra ? `${extra}\n${text}` : text, logoUrl, aboutHref };
}
