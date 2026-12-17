// Requests to /api go to the NestJS back end, so the browser only ever talks to one address.
const backend = process.env.BACKEND_URL || 'http://127.0.0.1:4100';

/** @type {import('next').NextConfig} */
const config = {
  devIndicators: false,
  turbopack: { root: import.meta.dirname },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${backend}/api/:path*` }];
  },
};

export default config;
