"use client";

import { Folder } from "@untitledui/icons";
import { Button } from "@/components/base/buttons/button";
import { PageFrame } from "@/components/hourswise/app-shell";
import { EmptyState } from "@/components/hourswise/states";

export const ProjectUnavailable = () => (
    <PageFrame title="Projects">
        <EmptyState
            icon={Folder}
            title="This project is no longer available."
            description="It was deleted. If you think that's a mistake, ask an Admin of your workspace: they can restore it for 30 days."
            primaryAction={
                <Button size="sm" href="/projects">
                    Go to projects
                </Button>
            }
        />
    </PageFrame>
);
