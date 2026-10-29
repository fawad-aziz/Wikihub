/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@wikihub/core", "@wikihub/markdown", "@wikihub/storage", "@wikihub/cli"],
  reactStrictMode: true,
};

export default nextConfig;
