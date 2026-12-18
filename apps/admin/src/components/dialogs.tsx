import { useState, type FormEvent } from 'react';
import { Button, Dialog, Textarea } from '@kismet/ui';

export interface ReasonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  label?: string;
  confirmLabel: string;
  danger?: boolean;
  loading?: boolean;
  error?: string | null;
  onSubmit: (reason: string) => void;
}

/** Confirmation dialog that requires a written reason for destructive or audited actions. */
export function ReasonDialog(props: ReasonDialogProps) {
  if (!props.open) return null;
  return <ReasonDialogContent {...props} />;
}

function ReasonDialogContent({
  onOpenChange,
  title,
  description,
  label = 'Reason',
  confirmLabel,
  danger = false,
  loading = false,
  error,
  onSubmit,
}: ReasonDialogProps) {
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setLocalError('Add a reason of at least 3 characters.');
      return;
    }
    setLocalError(null);
    onSubmit(trimmed);
  };

  return (
    <Dialog
      open
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={loading}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant={danger ? 'danger' : 'primary'}
            loading={loading}
            form="reason-dialog-form"
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-3" id="reason-dialog-form">
        <Textarea
          id="reason-dialog-reason"
          label={label}
          required
          rows={4}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          error={localError ?? error ?? undefined}
          hint="This reason is recorded in the audit log."
          autoFocus
        />
      </form>
    </Dialog>
  );
}
