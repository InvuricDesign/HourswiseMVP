/** @type {import('next').NextConfig} */
const nextConfig = {
    // The floating Next.js badge covers the sidebar account card in development.
    devIndicators: false,
    experimental: {
        optimizePackageImports: ["@untitledui/icons"],
    },
};

export default nextConfig;
