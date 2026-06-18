import { NextResponse } from 'next/server';

// Liveness probe consommée par le healthcheck docker-compose.
export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json({
    service: 'frontend',
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
}
