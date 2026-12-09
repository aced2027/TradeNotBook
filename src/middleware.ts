import { NextResponse, type NextRequest } from 'next/server'
import { newRequestId } from '@/lib/layers/logger'

/**
 * LAYERS 8 + 12 — edge middleware.
 *
 * Applies security headers to every response (defence in depth behind the
 * app's own validation) and stamps a request id so any response can be
 * correlated with the structured access logs.
 */

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'X-DNS-Prefetch-Control': 'on',
}

export function middleware(req: NextRequest) {
  const res = NextResponse.next()
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    res.headers.set(k, v)
  }
  res.headers.set('X-Request-Id', req.headers.get('x-request-id') ?? newRequestId())
  return res
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
