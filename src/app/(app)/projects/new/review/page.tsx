import type { Metadata } from "next";
import { PageFrame } from "@/components/hourswise/app-shell";
import { ReviewExtraction } from "@/components/hourswise/projects/new-project";

export const metadata: Metadata = { title: "Review your project" };

export default async function ReviewProjectPage({ searchParams }: { searchParams: Promise<{ draft?: string; brief?: string; skipped?: string }> }) {
    const { draft = "", brief, skipped } = await searchParams;
    return (
        <PageFrame title="Review your project" description="Check what was drafted, fix anything that's off, then create the project.">
            <ReviewExtraction draftId={draft} brief={brief ?? null} skipped={Number(skipped) || 0} />
        </PageFrame>
    );
}
