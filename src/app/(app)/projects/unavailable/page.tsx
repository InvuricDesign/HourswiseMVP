import type { Metadata } from "next";
import { ProjectUnavailable } from "@/components/hourswise/projects/project-unavailable";

export const metadata: Metadata = { title: "Project unavailable" };

/** Where a link to a deleted project lands (M05.10). */
export default function ProjectUnavailablePage() {
    return <ProjectUnavailable />;
}
