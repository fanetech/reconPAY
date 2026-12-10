'use client';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface ConfirmRequest {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
}

export function ConfirmDialog({
  request,
  onClose,
}: {
  request: ConfirmRequest | null;
  onClose: () => void;
}) {
  return (
    // React events bubble out of portals: keep them away from clickable parents.
    <div
      className="contents"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <Dialog open={request !== null} onOpenChange={(open) => !open && onClose()}>
        {request && (
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>{request.title}</DialogTitle>
              <DialogDescription>{request.description}</DialogDescription>
            </DialogHeader>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={onClose}>
                Annuler
              </Button>
              <Button
                variant={request.destructive ? 'destructive' : 'default'}
                onClick={() => {
                  onClose();
                  request.onConfirm();
                }}
              >
                {request.confirmLabel}
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
