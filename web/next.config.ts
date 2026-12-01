import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@cartograph/core"],
  reactStrictMode: true,
};

export default nextConfig;
