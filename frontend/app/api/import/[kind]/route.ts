import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

/**
 * Proxy d'upload (multipart) : relaie le fichier CSV vers le backend en
 * transmettant le cookie d'authentification. `kind` = "transactions" | "settlements".
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { kind: string } },
) {
  const kind = params.kind === 'settlements' ? 'settlements' : 'transactions';

  // On relaie le corps multipart tel quel (on reconstruit un FormData).
  const form = await req.formData();

  try {
    const res = await fetch(`${BACKEND_URL}/api/ingestion/${kind}`, {
      method: 'POST',
      headers: { cookie: req.headers.get('cookie') ?? '' },
      body: form,
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Backend injoignable' }, { status: 502 });
  }
}
