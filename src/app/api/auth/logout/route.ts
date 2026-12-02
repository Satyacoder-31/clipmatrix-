import { NextResponse } from 'next/server';
import { ROLE_COOKIE_MAP, SESSION_COOKIE_NAME, type PortalRole } from '@/lib/auth';

export async function POST(request: Request) {
  let portal: PortalRole | undefined;
  try {
    const p = new URL(request.url).searchParams.get('portal')?.toUpperCase();
    if (p === 'ADMIN' || p === 'BRAND' || p === 'CLIPPER') {
      portal = p;
    }
  } catch {}

  const response = NextResponse.json({ success: true, message: 'Logged out successfully' });
  const expired = {
    httpOnly: true,
    expires: new Date(0),
    path: '/',
  };

  if (portal) {
    // Only clear that portal's session cookie (and generic fallback) so other portal tabs stay signed in
    response.cookies.set(ROLE_COOKIE_MAP[portal], '', expired);
    response.cookies.set(SESSION_COOKIE_NAME, '', expired);
  } else {
    response.cookies.set(SESSION_COOKIE_NAME, '', expired);
    Object.values(ROLE_COOKIE_MAP).forEach((name) => {
      response.cookies.set(name, '', expired);
    });
  }

  return response;
}
