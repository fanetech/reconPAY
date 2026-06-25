import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

/**
 * Proxy générique authentifié : relaie /api/backend/<path> vers le backend
 * interne en transmettant le cookie HttpOnly. Le navigateur ne parle jamais
 * directement au backend (cf. CLAUDE.md §3).
 */
async function proxy(req: NextRequest, path: string[]): Promise<NextResponse> {
  const target = `${BACKEND_URL}/api/${path.join('/')}${req.nextUrl.search}`;
  const contentType = req.headers.get('content-type') ?? '';
  const isMultipart = contentType.includes('multipart/form-data');

  const headers: Record<string, string> = {
    cookie: req.headers.get('cookie') ?? '',
  };
  // Pour le JSON on fixe le Content-Type ; pour le multipart on laisse fetch
  // recalculer le boundary à partir du FormData (sinon parsing serveur cassé).
  if (!isMultipart) headers['Content-Type'] = 'application/json';

  const init: RequestInit = { method: req.method, headers, cache: 'no-store' };
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    init.body = isMultipart ? await req.formData() : await req.text();
  }

  try {
    const res = await fetch(target, init);
    const resType = res.headers.get('content-type') ?? '';
    // Réponses non-JSON (CSV, xlsx, pdf…) : relayer le flux brut tel quel.
    if (!resType.includes('application/json')) {
      const buf = await res.arrayBuffer();
      return new NextResponse(buf, {
        status: res.status,
        headers: {
          'Content-Type': resType || 'application/octet-stream',
          'Content-Disposition':
            res.headers.get('content-disposition') ?? 'inline',
        },
      });
    }
    const text = await res.text();
    const data = text ? JSON.parse(text) : {};
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Backend injoignable' }, { status: 502 });
  }
}

type Ctx = { params: { path: string[] } };

export const GET = (req: NextRequest, { params }: Ctx) =>
  proxy(req, params.path);
export const POST = (req: NextRequest, { params }: Ctx) =>
  proxy(req, params.path);
export const PATCH = (req: NextRequest, { params }: Ctx) =>
  proxy(req, params.path);
export const PUT = (req: NextRequest, { params }: Ctx) =>
  proxy(req, params.path);
export const DELETE = (req: NextRequest, { params }: Ctx) =>
  proxy(req, params.path);
