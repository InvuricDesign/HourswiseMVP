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
    },
};

export default nextConfig;
