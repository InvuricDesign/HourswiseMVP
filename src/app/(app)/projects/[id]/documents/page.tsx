import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocumentsScreen, type DocumentsTab } from "@/components/hourswise/documents/documents-screen";
import { aiOffMessage } from "@/lib/ai-messages";
import { currentVersion } from "@/server/domain/documents";
import { isReadOnly } from "@/server/domain/project";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Documents" };

const TABS = new Set(["files", "summary", "requirements", "gaps"]);

export default async function DocumentsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
    const [{ id }, { tab }] = await Promise.all([params, searchParams]);
    const { user, company, services } = await requireWorkspace();
    const project = await services.projects.overview(id);
    if (!project) notFound();
    const [view, summary, readChoices, gaps, reqs, ai] = await Promise.all([
        services.documents.view(company, id),
        services.documents.summary(id),
        services.documents.readChoices(id),
        services.documents.gaps(id),
        services.documents.requirements(id),
        services.documents.aiStatus(company.id),
    ]);
    const clients = project.project.kind === "client" ? await services.coordination.clientUsers(id) : [];
    if (!view) notFound();

    return (
        <DocumentsScreen
            initialTab={(TABS.has(tab ?? "") ? tab : "files") as DocumentsTab}
            data={{
                projectId: id,
                projectName: project.project.name,
                clients,
                isPm: view.canManage,
                canUpload: view.canUpload,
                canWork: company.role !== "leadership" && !isReadOnly(project.project),
                archived: isReadOnly(project.project),
                ai: ai.available ? { available: true } : { available: false, note: aiOffMessage(ai.reason, company.role === "admin") },
                documents: view.documents.map((d) => {
                    const v = currentVersion(d);
                    return {
                        id: d.id,
                        title: d.title,
                        docType: d.docType,
                        visibility: d.visibility,
                        fromClient: d.fromClient,
                        version: v?.version ?? 1,
                        versionId: v?.id ?? "",
                        fileName: v?.fileName ?? d.title,
                        sizeBytes: v?.sizeBytes ?? 0,
                        uploadedByName: v?.uploadedByName ?? null,
                        updatedAt: v?.createdAt ?? d.createdAt,
                        readState: d.read.state,
                        readReason: d.read.reason,
                        mine: d.createdBy === user.id,
                    };
                }),
                deleted: view.deleted.map((d) => ({ id: d.id, title: d.title, deletedAt: d.deletedAt! })),
                uploaders: view.uploaders,
                uploadersOverridden: view.uploadersOverridden,
                summary,
                readChoices,
                gaps,
                requirements: reqs.requirements,
                planItems: reqs.items,
            }}
        />
    );
}
