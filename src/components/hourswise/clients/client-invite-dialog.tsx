"use client";

import { useEffect, useState, useTransition } from "react";
import { CheckCircle, Send01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { inviteClientUserAction } from "@/app/(app)/clients/actions";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { TextArea } from "@/components/base/textarea/textarea";
import { Toggle } from "@/components/base/toggle/toggle";
import { FormAlert } from "@/components/hourswise/forms";
import { CopyLink, Select, Sheet } from "@/components/hourswise/people/people-kit";
import { clientAccessSummary } from "@/server/domain/people";

/**
 * Invite client users (Spec A, M03.04): name, email, client role, projects, Approver, note.
 * A plain summary shows what they'll see before sending; a different email domain warns, never blocks.
 */
export const ClientInviteDialog = ({
    open,
    onClose,
    client,
    projects,
    lockedProjectId,
    prefill,
    preview = false,
}: {
    open: boolean;
    onClose: () => void;
    client: { id: string; name: string; domain: string | null };
    /** This client's projects the inviter manages. */
    projects: { id: string; name: string }[];
    lockedProjectId?: string;
    /** A contact found in the project's documents (Spec B), invited from the Team section. */
    prefill?: { name: string; email: string | null } | null;
    /** Design gallery: sends nothing. */
    preview?: boolean;
}) => {
    const router = useRouter();
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [role, setRole] = useState<"project_member" | "executive">("project_member");
    const [approver, setApprover] = useState(false);
    const [picked, setPicked] = useState<string[]>(lockedProjectId ? [lockedProjectId] : []);
    const [note, setNote] = useState("");
    const [warning, setWarning] = useState<string | null>(null);
    const [error, setError] = useState<{ message: string; fieldErrors?: Record<string, string> } | null>(null);
    const [done, setDone] = useState<{ message: string; link?: string } | null>(null);
    const [pending, start] = useTransition();

    useEffect(() => {
        if (open && prefill) {
            setName(prefill.name);
            setEmail(prefill.email ?? "");
        }
    }, [open, prefill]);

    const reset = () => {
        setName("");
        setEmail("");
        setRole("project_member");
        setApprover(false);
        setPicked(lockedProjectId ? [lockedProjectId] : []);
        setNote("");
        setWarning(null);
        setError(null);
        setDone(null);
    };
    const close = () => {
        if (done) router.refresh();
        reset();
        onClose();
    };

    const send = (acknowledged: boolean) =>
        !preview &&
        start(async () => {
            setError(null);
            const r = await inviteClientUserAction(
                { clientId: client.id, name, email, role, approver, projectIds: role === "executive" ? [] : picked, note },
                acknowledged,
            ).catch(() => ({
                ok: false as const,
                message: "We couldn't reach Hourswise. Nothing was lost. Try again.",
            }));
            if (r.ok) return setDone({ message: r.message ?? "Invited.", link: r.link });
            if ("code" in r && r.code === "domain_warning") return setWarning(r.message);
            setError({ message: r.message, fieldErrors: "fieldErrors" in r ? r.fieldErrors : undefined });
        });

    const projectNames = projects.filter((p) => picked.includes(p.id)).map((p) => p.name);
    const summary = clientAccessSummary({ name: name || "This person", clientName: client.name, role, approver, projects: projectNames });
    const ready = name.trim() && email.trim() && (role === "executive" || picked.length > 0);

    if (done) {
        return (
            <Sheet
                open={open}
                onClose={close}
                title="Invite ready"
                description="The link works for 7 days. Until email is set up, copy it and send it yourself."
                actions={<Button onClick={close}>Done</Button>}
            >
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-secondary px-4 py-3">
                    <CheckCircle className="size-5 text-fg-success-primary" />
                    <span className="flex-1 text-sm text-primary">{done.message}</span>
                    {done.link && <CopyLink link={done.link} />}
                </div>
            </Sheet>
        );
    }

    if (warning) {
        return (
            <Sheet
                open={open}
                onClose={() => setWarning(null)}
                title={warning}
                description={`${email} is not a ${client.name} address. That's fine if it's right, for example a personal or partner email.`}
                actions={
                    <>
                        <Button color="secondary" onClick={() => setWarning(null)}>
                            Change email
                        </Button>
                        <Button onClick={() => send(true)} isLoading={pending} showTextWhileLoading>
                            Send anyway
                        </Button>
                    </>
                }
            />
        );
    }

    return (
        <Sheet
            open={open}
            onClose={close}
            title={`Invite someone from ${client.name}`}
            description="They see only their projects in the client portal, never anything internal."
            width="max-w-xl"
            actions={
                <>
                    <Button color="secondary" onClick={close} isDisabled={pending}>
                        Cancel
                    </Button>
                    <Button iconLeading={Send01} onClick={() => send(false)} isLoading={pending} showTextWhileLoading isDisabled={!ready}>
                        Send invite
                    </Button>
                </>
            }
        >
            {error && <FormAlert>{error.message}</FormAlert>}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                    label="Name"
                    isRequired
                    placeholder="Charito Reyes"
                    value={name}
                    onChange={setName}
                    isInvalid={Boolean(error?.fieldErrors?.name)}
                    hint={error?.fieldErrors?.name}
                    autoFocus
                />
                <Input
                    label="Email"
                    isRequired
                    type="email"
                    placeholder={`charito@${client.domain ?? "client.com"}`}
                    value={email}
                    onChange={setEmail}
                    isInvalid={Boolean(error?.fieldErrors?.email)}
                    hint={error?.fieldErrors?.email}
                />
            </div>
            <Select
                label="Client role"
                value={role}
                onChange={(v) => setRole(v as "project_member" | "executive")}
                options={[
                    { value: "project_member", label: "Client Project Member: the projects you pick" },
                    { value: "executive", label: `Client Executive: every ${client.name} project` },
                ]}
            />
            {role === "project_member" && (
                <fieldset className="flex flex-col gap-1.5">
                    <legend className="mb-1.5 text-sm font-medium text-secondary">Projects</legend>
                    {projects.length === 0 ? (
                        <p className="text-sm text-tertiary">You don't manage any {client.name} project yet. Create one, or ask its PM to invite them.</p>
                    ) : (
                        <ul className="max-h-48 divide-y divide-secondary overflow-y-auto rounded-xl border border-secondary">
                            {projects.map((p) => (
                                <li key={p.id}>
                                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2">
                                        <input
                                            type="checkbox"
                                            checked={picked.includes(p.id)}
                                            disabled={p.id === lockedProjectId}
                                            onChange={() => setPicked((x) => (x.includes(p.id) ? x.filter((i) => i !== p.id) : [...x, p.id]))}
                                            className="size-4 accent-[var(--color-brand-600)]"
                                        />
                                        <span className="text-sm text-primary">{p.name}</span>
                                    </label>
                                </li>
                            ))}
                        </ul>
                    )}
                    {error?.fieldErrors?.projectIds && <p className="text-sm text-error-primary">{error.fieldErrors.projectIds}</p>}
                </fieldset>
            )}
            <Toggle
                label="Approver"
                hint="Can receive approval requests. Others can still be asked to acknowledge."
                isSelected={approver}
                onChange={setApprover}
            />
            <TextArea label="Personal note (optional)" value={note} onChange={setNote} rows={2} maxLength={1000} />
            <p className="rounded-lg bg-secondary px-3 py-2.5 text-sm text-secondary" aria-live="polite">
                {summary}
            </p>
        </Sheet>
    );
};
