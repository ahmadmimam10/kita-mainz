/** Statischer Export für GitHub Pages.
 *  NEXT_PUBLIC_BASE_PATH wird im Deploy-Workflow automatisch auf "/<Repository-Name>" gesetzt. */
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
};

export default nextConfig;
