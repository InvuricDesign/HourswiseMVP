/**
 * The one email layout (Product Definition 8.2): every email links to the exact item and
 * says why the person is receiving it. Plain, light, no images, so it renders everywhere.
 */
type EmailContent = {
    workspaceName: string;
    title: string;
    body?: string | null;
    actionLabel?: string;
    /** Absolute link to the exact item. */
    actionUrl: string;
    /** Completes "You're receiving this because ...". */
    reason: string;
    /** A second, quieter link (for example Reset password next to Sign in). */
    secondary?: { label: string; url: string };
};

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The part of the email that is repeated when several are grouped into one. */
export function renderEmailSection(c: EmailContent): { html: string; text: string } {
    const body = c.body ? `<p style="margin:0 0 16px;color:#475467;font-size:15px;line-height:22px">${escape(c.body).replace(/\n/g, "<br />")}</p>` : "";
    const html = [
        `<h1 style="margin:0 0 8px;color:#101828;font-size:18px;line-height:26px;font-weight:600">${escape(c.title)}</h1>`,
        body,
        `<a href="${escape(c.actionUrl)}" style="display:inline-block;background:#7F56D9;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:10px 16px;border-radius:8px">${escape(c.actionLabel ?? "Open in Hourswise")}</a>`,
        c.secondary
            ? `<a href="${escape(c.secondary.url)}" style="display:inline-block;margin-left:12px;color:#6941C6;text-decoration:none;font-weight:600;font-size:14px;padding:10px 4px">${escape(c.secondary.label)}</a>`
            : "",
        `<p style="margin:16px 0 0;color:#667085;font-size:13px;line-height:18px">You're receiving this because ${escape(c.reason)}.</p>`,
    ].join("");
    const text = [
        c.title,
        c.body ?? "",
        `${c.actionLabel ?? "Open in Hourswise"}: ${c.actionUrl}`,
        c.secondary ? `${c.secondary.label}: ${c.secondary.url}` : "",
        `You're receiving this because ${c.reason}.`,
    ]
        .filter(Boolean)
        .join("\n\n");
    return { html, text };
}

/** Wraps sections in the outer frame. The frame is added at send time so grouped emails share one. */
export function wrapEmail(workspaceName: string, sectionsHtml: string): string {
    return [
        `<!doctype html><html><body style="margin:0;background:#F9FAFB;font-family:Figtree,Segoe UI,Helvetica,Arial,sans-serif">`,
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F9FAFB;padding:32px 16px"><tr><td align="center">`,
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border:1px solid #EAECF0;border-radius:12px">`,
        `<tr><td style="padding:24px 24px 0;color:#667085;font-size:13px">${escape(workspaceName)} on Hourswise</td></tr>`,
        `<tr><td style="padding:16px 24px 24px">${sectionsHtml}</td></tr>`,
        `</table></td></tr></table></body></html>`,
    ].join("");
}

/**
 * A digest (Spec D M13.02): sections per project with short lines, each section linking to its page, and an
 * unsubscribe link for digests only. The caller wraps it with `wrapEmail` (or it is queued and wrapped at send time).
 */
export function renderDigest(
    d: {
        subject: string;
        intro: string;
        sections: { heading: string; link: string; lines: { text: string; strong?: boolean; tone?: "error" | "warning" }[] }[];
    },
    o: { siteUrl: string; unsubscribeUrl: string | null; reason: string },
): { html: string; text: string } {
    const site = o.siteUrl.replace(/\/$/, "");
    const tone = { error: "#B42318", warning: "#B54708" } as const;
    const html = [
        `<h1 style="margin:0 0 8px;color:#101828;font-size:18px;line-height:26px;font-weight:600">${escape(d.subject)}</h1>`,
        `<p style="margin:0 0 16px;color:#475467;font-size:15px;line-height:22px">${escape(d.intro)}</p>`,
        ...d.sections.map(
            (s) =>
                `<div style="margin:0 0 16px;padding:12px 16px;border:1px solid #EAECF0;border-radius:8px">` +
                `<a href="${escape(site + s.link)}" style="color:#101828;font-size:15px;font-weight:600;text-decoration:none">${escape(s.heading)}</a>` +
                `<ul style="margin:8px 0 0;padding:0 0 0 18px;color:#475467;font-size:14px;line-height:21px">` +
                s.lines
                    .map((l) => `<li style="${l.tone ? `color:${tone[l.tone]};` : ""}${l.strong ? "font-weight:600;" : ""}">${escape(l.text)}</li>`)
                    .join("") +
                `</ul></div>`,
        ),
        `<p style="margin:16px 0 0;color:#667085;font-size:13px;line-height:18px">You're receiving this because ${escape(o.reason)}.` +
            (o.unsubscribeUrl ? ` <a href="${escape(o.unsubscribeUrl)}" style="color:#667085">Unsubscribe from digests</a>.` : "") +
            `</p>`,
    ].join("");
    const text = [
        d.subject,
        d.intro,
        ...d.sections.map((s) => [`${s.heading} (${site}${s.link})`, ...s.lines.map((l) => `- ${l.text}`)].join("\n")),
        `You're receiving this because ${o.reason}.`,
        o.unsubscribeUrl ? `Unsubscribe from digests: ${o.unsubscribeUrl}` : "",
    ]
        .filter(Boolean)
        .join("\n\n");
    return { html, text };
}
