import { DevShell } from "./dev-shell";

/** Design review gallery (development only, blocked in production by the proxy). */
export default async function DevShellPage({ searchParams }: { searchParams: Promise<{ section?: string; collapsed?: string }> }) {
    const { section = "home", collapsed } = await searchParams;
    return <DevShell section={section} collapsed={collapsed === "1"} />;
}
