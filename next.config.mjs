import path from "node:path";
import { fileURLToPath } from "node:url";

/** @type {import('next').NextConfig} */
const nextConfig = {
    // The floating Next.js badge covers the sidebar account card in development.
    devIndicators: false,
    // Pin the project root so a stray package-lock.json in a parent folder is ignored.
    turbopack: {
        root: path.dirname(fileURLToPath(import.meta.url)),
    },
    experimental: {
        optimizePackageImports: ["@untitledui/icons"],
        // Project documents (up to 5 files of 20 MB) are uploaded through server actions.
        serverActions: { bodySizeLimit: "100mb" },
        proxyClientMaxBodySize: "100mb",
    },
};

export default nextConfig;
