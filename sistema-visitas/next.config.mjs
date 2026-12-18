/** @type {import('next').NextConfig} */
const nextConfig = {
  // No Netlify o adaptador oficial cuida do empacotamento; nos demais (Docker/Node) usa o modo standalone
  output: process.env.NETLIFY || process.env.OPEN_NEXT || process.env.VERCEL ? undefined : 'standalone',
  poweredByHeader: false,
  serverExternalPackages: ['web-push', '@prisma/client', '.prisma/client', 'bcryptjs', 'nodemailer', 'exceljs', 'pg'],
  experimental: { serverActions: { bodySizeLimit: '12mb' } },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(self), microphone=()' },
        ],
      },
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }, { key: 'Service-Worker-Allowed', value: '/' }] },
    ];
  },
};
export default nextConfig;

// Permite usar getCloudflareContext() também no `next dev`
if (process.env.NODE_ENV === 'development' && process.env.OPEN_NEXT) {
  const { initOpenNextCloudflareForDev } = await import('@opennextjs/cloudflare');
  initOpenNextCloudflareForDev();
}
