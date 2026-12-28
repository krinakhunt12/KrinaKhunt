import type { NextConfig } from 'next';
import turnstile from './src/data/turnstile.json';

// Datadog receives browser data at browser-intake-<site>, with every dot but the last written as a dash.
const ddSite = (process.env.NEXT_PUBLIC_DATADOG_SITE || 'datadoghq.com').split('.');
const ddSuffix = ddSite.pop();
const datadogIntake = process.env.NEXT_PUBLIC_DATADOG_CLIENT_TOKEN ? ` https://browser-intake-${ddSite.join('-')}.${ddSuffix}` : '';

// What a page may load. Inline scripts stay allowed because the pages are static, so they cannot carry a nonce.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://challenges.cloudflare.com${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  'frame-src https://challenges.cloudflare.com',
  `connect-src 'self' https://cloudflareinsights.com https://api.github.com${datadogIntake}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');

const securityHeaders = Object.entries({
  'Content-Security-Policy': csp,
  'Strict-Transport-Security': 'max-age=63072000',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
}).map(([key, value]) => ({ key, value }));

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: { qualities: [75, 90] },
  async redirects() {
    const retired = ['nextjs-app-router-seo', 'css-3d-without-a-library', 'typescript-patterns-react', 'leafguard-ai-agriculture', 'fastapi-react-converters', 'openai-playground-integration', 'ai-powered-mern-stack', 'computer-vision-crop-management', 'mern-stack-scale', 'google-cloud-skills-boost', 'ai-agents-autonomous-future', 'ui-ux-microinteractions', 'crop-yield-prediction-ai'];
    return retired.map(id => ({ source: `/blogs/${id}`, destination: '/blogs', permanent: true }));
  },
  // For pages. Files in public/ are served by Cloudflare itself and take theirs from public/_headers.
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  env: {
    // A site key is public. It lives in a file so the admin panel can tell whether one is set.
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || turnstile.siteKey,
  },
};

export default nextConfig;
