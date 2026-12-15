'use client';

import { toast } from '@/lib/toast';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { UserPlus, Loader2, Mail } from 'lucide-react';
import { ConfirmDialog, type ConfirmRequest } from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface User {
  id: string;
  email: string;
  fullName: string;
  role: string;
  isActive: boolean;
  mustChangePassword?: boolean;
}

const ROLE_LABEL: Record<string, string> = {
  ANALYST: 'Analyste',
  SUPERVISOR: 'Superviseur',
  ADMIN: 'Administrateur',
};

export function UserManager({ initialUsers }: { initialUsers: User[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [form, setForm] = useState({
    email: '',
    fullName: '',
    role: 'ANALYST',
  });

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/backend/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.message ?? 'Échec de la création');
      }
      const created = (await res.json().catch(() => ({}))) as {
        emailSent?: boolean;
        emailError?: string;
      };
      setOpen(false);
      setForm({ email: '', fullName: '', role: 'ANALYST' });
      router.refresh();
      if (created.emailSent) {
        toast.success(`Utilisateur créé. Un mot de passe temporaire a été envoyé à ${form.email}.`);
      } else {
        toast.error(
          `Utilisateur créé, mais l'email n'a pas pu être envoyé${created.emailError ? ` (${created.emailError})` : ''}. Utilisez « Renvoyer l'accès ».`,
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  async function failure(res: Response, fallback: string) {
    const d = await res.json().catch(() => ({}));
    toast.error(Array.isArray(d.message) ? d.message.join(' ') : d.message ?? fallback);
  }

  async function changeRole(id: string, role: string) {
    const res = await fetch(`/api/backend/admin/users/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    if (res.ok) toast.success('Rôle modifié.');
    else await failure(res, 'Échec de la modification du rôle.');
    router.refresh();
  }

  async function resetAccess(u: User) {
    const res = await fetch(`/api/backend/admin/users/${u.id}/reset-access`, {
      method: 'POST',
    });
    if (!res.ok) {
      await failure(res, "Échec de l'envoi de l'accès.");
      return;
    }
    const d = (await res.json().catch(() => ({}))) as { emailSent?: boolean; emailError?: string };
    if (d.emailSent) toast.success(`Nouvel accès envoyé à ${u.email}.`);
    else toast.error(`Accès réinitialisé, mais l'email n'a pas pu être envoyé${d.emailError ? ` (${d.emailError})` : ''}.`);
    router.refresh();
  }

  async function toggleActive(u: User) {
    const res = u.isActive
      ? await fetch(`/api/backend/admin/users/${u.id}/deactivate`, {
          method: 'POST',
        })
      : await fetch(`/api/backend/admin/users/${u.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isActive: true }),
        });
    if (res.ok) toast.success(u.isActive ? 'Compte désactivé.' : 'Compte réactivé.');
    else await failure(res, 'Échec de la mise à jour du compte.');
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Utilisateurs</h2>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm">
              <UserPlus className="h-4 w-4" /> Nouvel utilisateur
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Créer un utilisateur</DialogTitle>
            </DialogHeader>
            <form onSubmit={create} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="fullName">Nom complet</Label>
                <Input
                  id="fullName"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Rôle</Label>
                <Select
                  value={form.role}
                  onValueChange={(v) => setForm({ ...form, role: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ANALYST">Analyste</SelectItem>
                    <SelectItem value="SUPERVISOR">Superviseur</SelectItem>
                    <SelectItem value="ADMIN">Administrateur</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <p className="text-xs text-muted-foreground">
                Un mot de passe temporaire est généré et envoyé par email à
                l&apos;utilisateur. Il devra le remplacer dès sa première connexion.
              </p>
              <Button type="submit" className="w-full" disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Créer
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nom</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Rôle</TableHead>
              <TableHead>Statut</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {initialUsers.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium">{u.fullName}</TableCell>
                <TableCell className="text-muted-foreground">{u.email}</TableCell>
                <TableCell>
                  <Select value={u.role} onValueChange={(v) => changeRole(u.id, v)}>
                    <SelectTrigger className="h-8 w-40">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ANALYST">Analyste</SelectItem>
                      <SelectItem value="SUPERVISOR">Superviseur</SelectItem>
                      <SelectItem value="ADMIN">Administrateur</SelectItem>
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1.5">
                    {u.isActive ? (
                      <Badge variant="success">Actif</Badge>
                    ) : (
                      <Badge variant="muted">Désactivé</Badge>
                    )}
                    {u.mustChangePassword && (
                      <Badge variant="warning">Mot de passe à changer</Badge>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-2">
                    {u.isActive && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setConfirmRequest({
                            title: 'Renvoyer l’accès ?',
                            description: `Un nouveau mot de passe temporaire sera envoyé à ${u.email}. L’ancien mot de passe cessera de fonctionner et ${u.fullName} devra en choisir un nouveau à sa prochaine connexion.`,
                            confirmLabel: 'Renvoyer',
                            onConfirm: () => void resetAccess(u),
                          })
                        }
                      >
                        <Mail className="h-3.5 w-3.5" /> Renvoyer l&apos;accès
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => toggleActive(u)}
                    >
                      {u.isActive ? 'Désactiver' : 'Réactiver'}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />
    </div>
  );
}
