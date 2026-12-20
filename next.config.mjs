/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    return [
      { source: '/manifest.webmanifest', headers: [{ key: 'Content-Type', value: 'application/manifest+json' }, { key: 'Cache-Control', value: 'no-store' }] },
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-store' }, { key: 'Service-Worker-Allowed', value: '/' }] },
    ];
  },
  async redirects() {
    return [
      { source: '/', destination: '/index.html', permanent: false },
    ];
  },
};
export default nextConfig;
