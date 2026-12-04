import { cache } from "react";
import "server-only";
import { AnthropicAIProvider } from "@/server/adapters/anthropic/ai-provider";
import { SupabaseAuthGateway } from "@/server/adapters/supabase/auth-gateway";
import { getSupabase } from "@/server/adapters/supabase/client";
import { SupabaseCompanyRepository } from "@/server/adapters/supabase/company-repository";
import { SupabaseDocumentStorage } from "@/server/adapters/supabase/document-storage";
import { SupabaseProjectRepository } from "@/server/adapters/supabase/project-repository";
import { serverEnv } from "@/server/env";
import { AuthService } from "@/server/services/auth-service";
import { ProjectService } from "@/server/services/project-service";
import { WorkspaceService } from "@/server/services/workspace-service";

/**
 * Composition root: the ONE place that chooses implementations.
 * To move off Supabase (Azure, AWS), write adapters for the interfaces in
 * src/server/ports.ts and swap them here. Nothing else changes.
 *
 * Built once per request (React cache), so every service in a request shares one
 * database client and one signed in user.
 */
export const services = cache(async () => {
    const db = await getSupabase();

    const auth = new AuthService(new SupabaseAuthGateway(db), serverEnv.siteUrl, process.env.NEXT_PUBLIC_ENABLE_MICROSOFT_SIGN_IN === "true");
    const companies = new SupabaseCompanyRepository(db);
    const ai = new AnthropicAIProvider(serverEnv.anthropicApiKey, serverEnv.anthropicModel);

    return {
        auth,
        workspaces: new WorkspaceService(companies, ai),
        projects: new ProjectService(new SupabaseProjectRepository(db), companies, new SupabaseDocumentStorage(db), ai),
    };
});
