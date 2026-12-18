import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Flag } from 'lucide-react';
import { Button, Dialog, Select, useToast } from '@kismet/ui';
import { apiRequest, fieldErrors, isApiError } from '../lib/api';

const CATEGORIES: Array<[string, string]> = [
  ['harassment', 'Harassment or bullying'],
  ['impersonation', 'Impersonation'],
  ['spam', 'Spam or scam'],
  ['suspicious_behavior', 'Suspicious behavior'],
  ['sexual_content', 'Sexual content'],
  ['hate_speech', 'Hate speech'],
  ['violence_threats', 'Violence or threats'],
  ['other', 'Something else'],
];

export type ReportContextType =
  'video_match' | 'message' | 'profile' | 'room' | 'event' | 'community' | 'other';

export interface SafetyReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reportedUserId: string;
  reportedName: string;
  contextType: ReportContextType;
  contextId?: string;
  onReported?: () => void;
}

/** Shared report dialog used from profiles, discovery, calls, rooms, events and messages. */
export function SafetyReportDialog({
  open,
  onOpenChange,
  reportedUserId,
  reportedName,
  contextType,
  contextId,
  onReported,
}: SafetyReportDialogProps) {
  const { toast } = useToast();
  const [category, setCategory] = useState('harassment');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const report = useMutation({
    mutationFn: () =>
      apiRequest<{ reportId: string; caseId: string }>('/api/v1/reports', {
        method: 'POST',
        body: {
          category,
          reportedUserId,
          contextType,
          contextId: contextId ?? (contextType === 'profile' ? reportedUserId : undefined),
          ...(note.trim() ? { description: note.trim() } : {}),
        },
      }),
    onSuccess: () => {
      toast({
        title: 'Report submitted',
        description: 'A moderator will review your report. You can track it in the safety centre.',
        variant: 'success',
      });
      setNote('');
      setError(null);
      onOpenChange(false);
      onReported?.();
    },
    onError: (err) => {
      const fields = fieldErrors(err);
      setError(
        fields.description ?? fields.category ?? (isApiError(err) ? err.message : 'Try again.'),
      );
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Report ${reportedName}`}
      description="Tell us what happened. Reports create a moderation case and are reviewed by a moderator."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            loading={report.isPending}
            onClick={() => report.mutate()}
            leftIcon={<Flag className="size-4" aria-hidden="true" />}
            data-testid="report-submit"
          >
            Submit report
          </Button>
        </>
      }
    >
      <div data-testid="report-dialog" className="space-y-4">
        <Select
          id="report-category"
          label="Category"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          data-testid="report-category"
        >
          {CATEGORIES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <div>
          <label htmlFor="report-note" className="mb-1 block text-sm text-cream-300">
            What happened? (optional, required for “Something else”)
          </label>
          <textarea
            id="report-note"
            data-testid="report-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={4}
            maxLength={2000}
            placeholder="Share the details that help a moderator understand the situation."
            className="w-full rounded-md border border-white/10 bg-ink-900 px-3 py-2 text-sm text-cream-100 placeholder:text-cream-600 focus:border-ember-500/60 focus:outline-none"
          />
        </div>
        {error ? (
          <p role="alert" className="text-sm text-danger-300">
            {error}
          </p>
        ) : null}
        <p className="text-xs leading-relaxed text-cream-500">
          Kismet does not record calls or scan video and audio. A report stores only the details on
          this form and references to the content you reported.
        </p>
      </div>
    </Dialog>
  );
}
