/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Build standalone pour une image Docker légère.
  output: 'standalone',
};

export default nextConfig;
