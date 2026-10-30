/** @type {import("next").NextConfig} */
const nextConfig = {
  output: "standalone",
  transpilePackages: ["@wikihub/core", "@wikihub/markdown", "@wikihub/storage", "@wikihub/cli"],
  webpack: (config) => {
    // The workspace packages ship raw TypeScript and import their own modules
    // with NodeNext ".js" extensions; tell webpack that a ".js" import may
    // resolve to a ".ts" source file.
    config.resolve = {
      ...config.resolve,
      extensionAlias: { ".js": [".ts", ".tsx", ".js"] },
    };
    return config;
  },
};

export default nextConfig;
