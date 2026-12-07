"use client";

import { useRef, useState, useTransition } from "react";
import { Plus, Trash01, Upload01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { createClientAction, updateClientAction } from "@/app/(app)/clients/actions";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { TextArea } from "@/components/base/textarea/textarea";
import { FormAlert } from "@/components/hourswise/forms";
import { Sheet } from "@/components/hourswise/people/people-kit";

export type ClientFormValues = { name: string; website: string; internalNotes: string; holidays: { day: string; name: string }[] };

const fmt = (day: string) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * Add or edit a client (Spec A, M03.03): name, website, internal notes (never shown to the client),
 * and the client's own holidays, added one by one or uploaded like the workspace's (M02.02).
 */
export const ClientForm = ({ open, onClose, clientId, initial }: { open: boolean; onClose: () => void; clientId?: string; initial?: ClientFormValues }) => {
    const router = useRouter();
    const [v, setV] = useState<ClientFormValues>(initial ?? { name: "", website: "", internalNotes: "", holidays: [] });
    const [day, setDay] = useState("");
    const [dayName, setDayName] = useState("");
    const [near, setNear] = useState<{ id: string; message: string } | null>(null);
    const [error, setError] = useState<{ message: string; fieldErrors?: Record<string, string> } | null>(null);
    const [problems, setProblems] = useState<string[]>([]);
    const [pending, start] = useTransition();
    const fileRef = useRef<HTMLInputElement>(null);

    const payload = () => ({ name: v.name, website: v.website, internalNotes: v.internalNotes, holidays: v.holidays.map((h) => [h.day, h.name]) });

    const save = (confirmedNew = false) =>
        start(async () => {
            setError(null);
            const r = await (clientId ? updateClientAction(clientId, payload()) : createClientAction(payload(), confirmedNew)).catch(() => ({
                ok: false as const,
                message: "We couldn't reach Hourswise. Nothing was lost. Try again.",
            }));
            if (r.ok) {
                onClose();
                if (!clientId && r.id) router.push(`/clients/${r.id}`);
                else router.refresh();
                return;
            }
            if ("code" in r && r.code === "near_match") return setNear({ id: r.fieldErrors?.name ?? "", message: r.message });
            setError({ message: r.message, fieldErrors: "fieldErrors" in r ? r.fieldErrors : undefined });
        });

    const addHoliday = () => {
        if (!day || !dayName.trim()) return;
        if (v.holidays.some((h) => h.day === day)) return setProblems([`${fmt(day)} is already on the list.`]);
        setV((x) => ({ ...x, holidays: [...x.holidays, { day, name: dayName.trim() }].sort((a, b) => a.day.localeCompare(b.day)) }));
        setDay("");
        setDayName("");
        setProblems([]);
    };

    const upload = async (f: File) => {
        const { parseHolidayRows, readCsv } = await import("@/server/domain/company");
        let rows: string[][];
        try {
            if (/\.(xlsx|xls)$/i.test(f.name)) {
                const { readSheet } = await import("read-excel-file/browser");
                rows = (await readSheet(f)).map((r) => r.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : String(c ?? ""))));
            } else rows = readCsv(await f.text());
        } catch {
            return setProblems(["We couldn't read that file. Use Excel or CSV with two columns, Date and Name."]);
        }
        const { good, problems: bad } = parseHolidayRows(rows, new Set(v.holidays.map((h) => h.day)));
        setV((x) => ({ ...x, holidays: [...x.holidays, ...good].sort((a, b) => a.day.localeCompare(b.day)) }));
        setProblems([
            `${good.length} ${good.length === 1 ? "holiday" : "holidays"} added.`,
            ...bad.slice(0, 8).map((p) => `Row ${p.row} (${p.value}): ${p.reason}`),
        ]);
    };

    if (near) {
        return (
            <Sheet
                open={open}
                onClose={() => setNear(null)}
                title={near.message}
                description={`You already have a client with a similar name. Open it instead, or add "${v.name}" as a different client.`}
                actions={
                    <>
                        <Button
                            color="secondary"
                            onClick={() => {
                                setNear(null);
                                save(true);
                            }}
                            isLoading={pending}
                        >
                            No, add a new client
                        </Button>
                        <Button href={`/clients/${near.id}`}>Yes, open it</Button>
                    </>
                }
            />
        );
    }

    return (
        <Sheet
            open={open}
            onClose={onClose}
            title={clientId ? "Edit client" : "Add client"}
            description="Each client is set up once, with its people and projects."
            width="max-w-xl"
            actions={
                <>
                    <Button color="secondary" onClick={onClose} isDisabled={pending}>
                        Cancel
                    </Button>
                    <Button onClick={() => save(false)} isLoading={pending} showTextWhileLoading isDisabled={!v.name.trim()}>
                        {clientId ? "Save" : "Add client"}
                    </Button>
                </>
            }
        >
            {error && <FormAlert>{error.message}</FormAlert>}
            <Input
                label="Name"
                isRequired
                placeholder="Flick Anticimex"
                value={v.name}
                onChange={(name) => setV((x) => ({ ...x, name }))}
                isInvalid={Boolean(error?.fieldErrors?.name)}
                hint={error?.fieldErrors?.name}
                autoFocus
            />
            <Input
                label="Website (optional)"
                placeholder="flick.io"
                value={v.website}
                onChange={(website) => setV((x) => ({ ...x, website }))}
                isInvalid={Boolean(error?.fieldErrors?.website)}
                hint={error?.fieldErrors?.website ?? "We warn you when someone is invited from a different email domain."}
            />
            <TextArea
                label="Internal notes (optional)"
                hint="Never shown to the client."
                value={v.internalNotes}
                onChange={(internalNotes) => setV((x) => ({ ...x, internalNotes }))}
                rows={3}
                maxLength={4000}
            />
            <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-medium text-secondary">Client holidays (optional)</legend>
                <p className="text-sm text-tertiary">Skipped when counting due dates for this client's actions and approvals.</p>
                <div className="flex flex-wrap items-end gap-2">
                    <input
                        type="date"
                        aria-label="Holiday date"
                        value={day}
                        onChange={(e) => setDay(e.target.value)}
                        className="h-10 rounded-lg bg-primary px-3 text-sm ring-1 ring-primary ring-inset"
                    />
                    <input
                        aria-label="Holiday name"
                        placeholder="Name"
                        value={dayName}
                        onChange={(e) => setDayName(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && addHoliday()}
                        className="h-10 min-w-0 flex-1 rounded-lg bg-primary px-3 text-sm ring-1 ring-primary ring-inset"
                    />
                    <Button size="md" color="secondary" iconLeading={Plus} onClick={addHoliday} isDisabled={!day || !dayName.trim()}>
                        Add
                    </Button>
                    <Button size="md" color="secondary" iconLeading={Upload01} onClick={() => fileRef.current?.click()}>
                        Upload list
                    </Button>
                    <input
                        ref={fileRef}
                        type="file"
                        accept=".xlsx,.xls,.csv,text/csv"
                        hidden
                        onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0]).finally(() => (e.target.value = ""))}
                    />
                </div>
                {problems.length > 0 && (
                    <ul className="rounded-lg bg-secondary px-3 py-2 text-sm text-secondary">
                        {problems.map((p) => (
                            <li key={p}>{p}</li>
                        ))}
                    </ul>
                )}
                {v.holidays.length > 0 && (
                    <ul className="max-h-48 divide-y divide-secondary overflow-y-auto rounded-xl border border-secondary">
                        {v.holidays.map((h) => (
                            <li key={h.day} className="flex items-center gap-3 px-3 py-2 text-sm">
                                <span className="w-36 shrink-0 text-tertiary">{fmt(h.day)}</span>
                                <span className="flex-1 truncate text-primary">{h.name}</span>
                                <button
                                    aria-label={`Remove ${h.name}`}
                                    onClick={() => setV((x) => ({ ...x, holidays: x.holidays.filter((y) => y.day !== h.day) }))}
                                    className="rounded-md p-1 text-fg-quaternary hover:bg-primary_hover hover:text-fg-error-primary"
                                >
                                    <Trash01 className="size-4" />
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </fieldset>
        </Sheet>
    );
};
