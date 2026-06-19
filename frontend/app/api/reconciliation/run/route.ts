import { NextRequest, NextResponse } from 'next/server';

// Proxy serveur : relaie vers le backend interne en transmettant le cookie
// d'authentification (le run de réconciliation exige ANALYST/SUPERVISOR).
export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

export async function POST(req: NextRequest) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/reconciliation/run`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        cookie: req.headers.get('cookie') ?? '',
      },
      body: JSON.stringify({ triggeredBy: 'console' }),
      cache: 'no-store',
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Backend injoignable' }, { status: 502 });
  }
}
