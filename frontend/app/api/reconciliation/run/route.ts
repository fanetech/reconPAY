import { NextResponse } from 'next/server';

// Proxy serveur : le navigateur appelle cette route, qui relaie vers le backend
// interne (réseau Docker). Évite d'exposer l'URL backend au client.
export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

export async function POST() {
  try {
    const res = await fetch(`${BACKEND_URL}/api/reconciliation/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ triggeredBy: 'console' }),
      cache: 'no-store',
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json(
      { error: 'Backend injoignable' },
      { status: 502 },
    );
  }
}
