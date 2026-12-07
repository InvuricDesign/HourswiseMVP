import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import "server-only";
import { extractPage, isPrivateAddress } from "@/server/domain/website";
import type { WebsiteReader } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";

/**
 * Reads a company's public home page (and its About page when linked) as plain text, for
 * Fill from website (Spec A, M01.08.S2). Only public http or https addresses: private, local and
 * internal network addresses are refused at every hop, redirects included.
 */

const MAX_BYTES = 1_500_000;
const MAX_TEXT = 20_000;
const MAX_REDIRECTS = 3;
const COULD_NOT_READ = "We couldn't read that website. You can fill the details in below.";

async function assertPublic(url: URL) {
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("scheme");
    if (url.username || url.password) throw new Error("credentials");
    if (url.port && url.port !== "80" && url.port !== "443") throw new Error("port");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!host.includes(".") || /\.(local|internal|localhost|lan|home|corp)$/i.test(host)) throw new Error("host");
    const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
    if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) throw new Error("private");
}

async function fetchPage(start: URL, deadline: number): Promise<{ url: URL; html: string }> {
    let url = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        await assertPublic(url);
        const response = await fetch(url, {
            redirect: "manual",
            headers: { "user-agent": "HourswiseBot/1.0 (+https://hourswise.com)", accept: "text/html,application/xhtml+xml" },
            signal: AbortSignal.timeout(Math.max(500, deadline - Date.now())),
        });
        if (response.status >= 300 && response.status < 400) {
            const location = response.headers.get("location");
            if (!location) throw new Error("redirect");
            url = new URL(location, url);
            continue;
        }
        if (!response.ok) throw new Error(`status ${response.status}`);
        if (!/html/i.test(response.headers.get("content-type") ?? "")) throw new Error("not html");
        const reader = response.body?.getReader();
        if (!reader) throw new Error("empty");
        const chunks: Uint8Array[] = [];
        let size = 0;
        while (size < MAX_BYTES) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            size += value.length;
        }
        await reader.cancel().catch(() => undefined);
        return { url, html: new TextDecoder().decode(Buffer.concat(chunks)) };
    }
    throw new Error("too many redirects");
}

export class HttpWebsiteReader implements WebsiteReader {
    constructor(private readonly timeoutMs = 8_000) {}

    async read(raw: string): Promise<Result<{ url: string; title: string | null; text: string; logoUrl: string | null }>> {
        const deadline = Date.now() + this.timeoutMs;
        let start: URL;
        try {
            start = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
        } catch {
            return fail("invalid_url", COULD_NOT_READ);
        }
        try {
            const home = await fetchPage(start, deadline);
            const page = extractPage(home.html, home.url);
            let text = page.text;
            if (page.aboutHref && Date.now() < deadline - 1_500) {
                try {
                    const aboutUrl = new URL(page.aboutHref, home.url);
                    if (aboutUrl.hostname === home.url.hostname) {
                        const about = await fetchPage(aboutUrl, deadline);
                        text = `${text}\n\nAbout page:\n${extractPage(about.html, about.url).text}`;
                    }
                } catch {
                    // The home page alone is enough.
                }
            }
            if (text.length < 40) return fail("empty", COULD_NOT_READ);
            return ok({ url: home.url.toString(), title: page.title, text: text.slice(0, MAX_TEXT), logoUrl: page.logoUrl });
        } catch {
            return fail("unreachable", COULD_NOT_READ);
        }
    }
}
