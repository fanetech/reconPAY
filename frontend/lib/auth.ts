import { cookies } from 'next/headers';

export type Role = 'ANALYST' | 'SUPERVISOR' | 'ADMIN';

export interface CurrentUser {
  userId: string;
  email: string;
  role: Role;
  fullName: string;
  organizationId: string;
  organizationName: string;
  mustChangePassword: boolean;
}

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

/**
 * Récupère l'utilisateur courant côté serveur en relayant le cookie HttpOnly
 * au backend. Renvoie null si non authentifié.
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const cookieHeader = cookies().toString();
  if (!cookieHeader) return null;
  try {
    const res = await fetch(`${BACKEND_URL}/api/auth/me`, {
      headers: { cookie: cookieHeader },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as CurrentUser;
  } catch {
    return null;
  }
}

const ROLE_LABELS: Record<Role, string> = {
  ANALYST: 'Analyste',
  SUPERVISOR: 'Superviseur',
  ADMIN: 'Administrateur',
};

export const roleLabel = (r: Role): string => ROLE_LABELS[r] ?? r;
