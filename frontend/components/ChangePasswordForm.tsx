'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Eye, EyeOff, Loader2, LogOut } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

const MIN_LENGTH = 8;

/**
 * Changement de mot de passe. `forced` : première connexion avec un mot de
 * passe temporaire, le reste de la plateforme reste inaccessible tant que ce
 * formulaire n'a pas abouti.
 */
export function ChangePasswordForm({
  forced,
  fullName,
}: {
  forced: boolean;
  fullName: string;
}) {
  const router = useRouter();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (next.length < MIN_LENGTH) {
      toast.error(`Le nouveau mot de passe doit faire au moins ${MIN_LENGTH} caractères.`);
      return;
    }
    if (next !== confirm) {
      toast.error('La confirmation ne correspond pas au nouveau mot de passe.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/backend/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(
          Array.isArray(d.message) ? d.message.join(' ') : d.message ?? 'Échec du changement.',
        );
      }
      toast.success('Mot de passe modifié.');
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  const type = show ? 'text' : 'password';

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-6">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,hsl(var(--primary)/0.15),transparent_55%)]" />
      <div className="relative w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center">
            <Logo className="h-full w-full" />
          </div>
          <h1 className="text-xl font-semibold">reconPAY</h1>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>
              {forced ? 'Choisissez votre mot de passe' : 'Changer le mot de passe'}
            </CardTitle>
            <CardDescription>
              {forced
                ? `Bienvenue ${fullName}. Remplacez le mot de passe temporaire reçu par email pour accéder à la plateforme.`
                : 'Saisissez votre mot de passe actuel puis le nouveau.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="current">
                  {forced ? 'Mot de passe temporaire' : 'Mot de passe actuel'}
                </Label>
                <Input
                  id="current"
                  type={type}
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="next">Nouveau mot de passe (min. {MIN_LENGTH})</Label>
                <Input
                  id="next"
                  type={type}
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                  autoComplete="new-password"
                  minLength={MIN_LENGTH}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirm">Confirmer le nouveau mot de passe</Label>
                <Input
                  id="confirm"
                  type={type}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                  required
                />
              </div>
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                {show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {show ? 'Masquer les mots de passe' : 'Afficher les mots de passe'}
              </button>
              <Button type="submit" className="w-full" disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Enregistrer
              </Button>
              {forced ? (
                <Button type="button" variant="ghost" size="sm" className="w-full" onClick={logout}>
                  <LogOut className="h-4 w-4" /> Se déconnecter
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  onClick={() => router.push('/dashboard')}
                >
                  Annuler
                </Button>
              )}
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
