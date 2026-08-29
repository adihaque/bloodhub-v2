/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    domains: ['firebasestorage.googleapis.com'],
  },
  // Deploying to Vercel now instead of static Firebase Hosting, so we use
  // Next.js's normal server runtime (API routes, no 'output: export').
};

export default nextConfig;
