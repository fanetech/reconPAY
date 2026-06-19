import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

// Proxy serveur pour le tableau filtrable (relaie les query params au backend).
export async function GET(req: NextRequest) {
  const qs = req.nextUrl.searchParams.toString();
  try {
    const res = await fetch(
      `${BACKEND_URL}/api/reconciliation/transactions?${qs}`,
      { cache: 'no-store', headers: { cookie: req.headers.get('cookie') ?? '' } },
    );
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Backend injoignable' }, { status: 502 });
  }
}
