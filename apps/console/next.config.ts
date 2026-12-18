import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Shared TypeScript packages from the monorepo are compiled from source.
  transpilePackages: ["@ruwa/money"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
