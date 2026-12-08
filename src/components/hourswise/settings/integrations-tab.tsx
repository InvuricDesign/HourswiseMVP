import { Section } from "@/components/hourswise/settings/settings-kit";

type Tool = { name: string; monogram: string; does: string; who: string };
type Wave = { order: number; title: string; tools: Tool[] };

/** Spec E (M18), in its build order. Nothing here connects yet; the page shows what is coming and where it will live. */
export const INTEGRATION_WAVES: Wave[] = [
    {
        order: 1,
        title: "Task tracking: first",
        tools: [
            {
                name: "Jira",
                monogram: "J",
                does: "Link a project to a Jira project. Status, assignee and due dates flow in; check-in updates and blockers go back to Jira.",
                who: "An Admin connects your Jira site; each PM links their project.",
            },
        ],
    },
    {
        order: 2,
        title: "Chat",
        tools: [
            {
                name: "Slack",
                monogram: "S",
                does: "Answer the daily check-in with quick status buttons and get your notifications in Slack.",
                who: "An Admin connects your Slack workspace; each person links their own account.",
            },
            {
                name: "Microsoft Teams",
                monogram: "T",
                does: "Answer the daily check-in and get your notifications in Teams.",
                who: "An Admin connects your Teams workspace; each person links their own account.",
            },
        ],
    },
    {
        order: 3,
        title: "Calendars and files",
        tools: [
            {
                name: "Google Workspace",
                monogram: "G",
                does: "Meeting suggestions avoid busy times in Google Calendar (free and busy only). Link files from Google Drive instead of uploading copies.",
                who: "Each person connects their own calendar.",
            },
            {
                name: "Microsoft 365",
                monogram: "M",
                does: "Meeting suggestions avoid busy times in Outlook (free and busy only). Link files from OneDrive and SharePoint instead of uploading copies.",
                who: "Each person connects their own calendar.",
            },
        ],
    },
    {
        order: 4,
        title: "More task tools",
        tools: [
            {
                name: "Asana",
                monogram: "A",
                does: "Link a project to an Asana project. Status, assignee and due dates flow in; status changes go back.",
                who: "An Admin connects your Asana workspace; each PM links their project.",
            },
            {
                name: "Monday",
                monogram: "Mo",
                does: "Link a project to a Monday board. Status, assignee and due dates flow in; status changes go back.",
                who: "An Admin connects your Monday account; each PM links their project.",
            },
        ],
    },
];

/** Settings, Integrations (Spec E M18.01 placeholder): every tool as Coming soon, in build order. No connections exist yet. */
export const IntegrationsTab = () => (
    <div className="flex flex-col gap-6">
        <Section
            title="Integrations"
            description="Connect the tools your team already uses. Everything in Hourswise works without them; integrations only save typing. These arrive after testing, in this order."
        >
            <ul className="flex flex-col gap-1.5 text-sm text-tertiary">
                <li>Each tool stays the source of truth for its own records. Hourswise shows where a value came from and when it last synced.</li>
                <li>You connect through the tool&apos;s own sign in. Hourswise never asks for a password, and asks only for the access it needs.</li>
                <li>Integrations don&apos;t use AI credits.</li>
            </ul>
        </Section>
        {INTEGRATION_WAVES.map((wave, w) => (
            <section key={wave.order} className="flex hw-rise flex-col gap-3" style={{ animationDelay: `${60 + w * 60}ms` }} aria-label={wave.title}>
                <h3 className="font-display text-md font-semibold text-primary">
                    <span className="mr-2 text-tertiary">{wave.order}.</span>
                    {wave.title}
                </h3>
                <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {wave.tools.map((tool) => (
                        <li key={tool.name} className="flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-5" aria-label={tool.name}>
                            <div className="flex items-start justify-between gap-3">
                                <span className="flex size-10 items-center justify-center rounded-lg bg-secondary font-display text-md font-semibold text-secondary ring-1 ring-secondary">
                                    {tool.monogram}
                                </span>
                                <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-tertiary">Coming soon</span>
                            </div>
                            <div className="flex flex-col gap-1">
                                <h4 className="text-md font-semibold text-primary">{tool.name}</h4>
                                <p className="text-sm text-tertiary">{tool.does}</p>
                                <p className="text-xs text-quaternary">{tool.who}</p>
                            </div>
                        </li>
                    ))}
                </ul>
            </section>
        ))}
    </div>
);
