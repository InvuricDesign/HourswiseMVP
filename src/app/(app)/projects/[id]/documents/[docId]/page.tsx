import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocumentPage } from "@/components/hourswise/documents/document-page";
import { aiOffMessage } from "@/lib/ai-messages";
import { fileTypeOf } from "@/lib/files";
import { currentVersion } from "@/server/domain/documents";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Document" };

export default async function DocumentDetailPage({ params }: { params: Promise<{ id: string; docId: string }> }) {
    const { id, docId } = await params;
    const { user, company, services } = await requireWorkspace();
    const [project, view, ai] = await Promise.all([
        services.projects.overview(id),
        services.documents.view(company, id),
        services.documents.aiStatus(company.id),
    ]);
    const doc = view?.documents.find((d) => d.id === docId);
    if (!project || !view || !doc) notFound();

    const current = currentVersion(doc);
    const kind = current ? fileTypeOf(current.fileName)?.kind : undefined;
    const previewKind = kind === "pdf" ? "pdf" : kind === "image" ? "image" : kind === "text" || kind === "csv" || kind === "word" ? "text" : "none";
    const [url, text] = await Promise.all([
        current && (previewKind === "pdf" || previewKind === "image") ? services.documents.link(current.id, false) : Promise.resolve(null),
        current && previewKind === "text" ? services.documents.versionText(current.id) : Promise.resolve(null),
    ]);

    return (
        <DocumentPage
            projectId={id}
            projectName={project.project.name}
            doc={{
                id: doc.id,
                title: doc.title,
                docType: doc.docType,
                visibility: doc.visibility,
                fromClient: doc.fromClient,
                mine: doc.createdBy === user.id,
            }}
            versions={doc.versions}
            read={doc.read}
            canWork={company.role !== "leadership"}
            isPm={view.canManage}
            canRestrict={project.project.canSeeBudget}
            canUpload={view.canUpload}
            ai={ai.available ? { available: true } : { available: false, note: aiOffMessage(ai.reason, company.role === "admin") }}
            preview={{ kind: previewKind, url: url && url.ok ? url.data : null, text: text ? text.slice(0, 60_000) : null }}
        />
    );
}
