import { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

/**
 * Proxy binaire pour les rapports (xlsx/pdf) : transmet le cookie et renvoie
 * le flux brut avec ses en-têtes (le proxy JSON générique ne convient pas).
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { file: string } },
) {
  const res = await fetch(
    `${BACKEND_URL}/api/reports/${params.file}${req.nextUrl.search}`,
    { headers: { cookie: req.headers.get('cookie') ?? '' }, cache: 'no-store' },
  );
  if (!res.ok) {
    return new Response('Rapport indisponible', { status: res.status });
  }
  const buffer = await res.arrayBuffer();
  return new Response(buffer, {
    status: 200,
    headers: {
      'Content-Type':
        res.headers.get('content-type') ?? 'application/octet-stream',
      'Content-Disposition':
        res.headers.get('content-disposition') ?? 'attachment',
    },
  });
}
