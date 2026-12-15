import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { writeClipboard } from '../../lib/dataExport';
import { useI18n } from '../../i18n';
import { toast } from '../../lib/toast';

const FEEDBACK_MS = 1500;

interface CopyButtonProps {
  text: string;
  label?: string;
  className?: string;
}

export function CopyButton({ text, label, className = '' }: CopyButtonProps) {
  const { t } = useI18n();
  const shownLabel = label ?? t('common.actions.copy');
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = () => {
    writeClipboard(text).then(
      () => {
        setCopied(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setCopied(false), FEEDBACK_MS);
      },
      () => toast.error(t('ui.copy.failed'))
    );
  };

  return (
    <button
      type="button"
      onClick={copy}
      title={copied ? t('ui.copy.copied') : shownLabel}
      aria-label={copied ? t('ui.copy.copied') : shownLabel}
      className={`p-1 rounded-md opacity-60 hover:opacity-100 focus-visible:opacity-100 hover:bg-accent/60 transition-opacity shrink-0 ${className}`}
    >
      {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}
