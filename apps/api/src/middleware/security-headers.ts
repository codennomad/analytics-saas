import { FastifyInstance } from 'fastify';

interface SecurityHeadersOptions {
  cspDirectives?: string[];
  enableHSTS?: boolean;
  hstsMaxAge?: number;
}

export function registerSecurityHeaders(
  app: FastifyInstance,
  options: SecurityHeadersOptions = {}
) {
  const {
    cspDirectives = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://js.stripe.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: https:",
      "connect-src 'self' https://api.stripe.com",
      "frame-src https://js.stripe.com https://hooks.stripe.com",
    ],
    enableHSTS = true,
    hstsMaxAge = 31536000, // 1 year
  } = options;

  app.addHook('onSend', async (request, reply) => {
    // Content Security Policy
    reply.header('Content-Security-Policy', cspDirectives.join('; '));

    // HSTS (HTTP Strict Transport Security)
    if (enableHSTS) {
      reply.header(
        'Strict-Transport-Security',
        `max-age=${hstsMaxAge}; includeSubDomains; preload`
      );
    }

    // Prevent MIME type sniffing
    reply.header('X-Content-Type-Options', 'nosniff');

    // Prevent clickjacking
    reply.header('X-Frame-Options', 'DENY');

    // XSS Protection (legacy browsers)
    reply.header('X-XSS-Protection', '1; mode=block');

    // Referrer Policy
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');

    // Permissions Policy (disable unnecessary features)
    reply.header(
      'Permissions-Policy',
      'geolocation=(), microphone=(), camera=(), payment=(self)'
    );

    // Remove X-Powered-By header (default in Fastify, but ensure it's gone)
    reply.removeHeader('X-Powered-By');
  });

  console.log('[Security] Security headers registered');
}
