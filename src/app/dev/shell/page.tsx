import { DevShell } from "./dev-shell";

/** Design review gallery (development only, blocked in production by the proxy). */
export default async function DevShellPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
    const { section = "home" } = await searchParams;
    return <DevShell section={section} />;
}
