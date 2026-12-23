import React, { useState } from 'react';
import { OverlayPresence } from '../ui/OverlayPresence';
import { Modal, ModalPanel } from '../ui/Modal';
import { invokeErrorMessage } from '../../lib/invokeError';
import type { CellCodec } from '../../lib/cellCodec';
import { X, Check, Copy, Code, AlertCircle } from 'lucide-react';
import { useI18n } from '../../i18n';

interface JsonModalProps {
  isOpen: boolean;
  columnName: string;
  initialValue: any;
  onSave: (val: any) => void;
  onClose: () => void;
  readOnly?: boolean;
  codec?: CellCodec['json'];
}

const JsonModalBody: React.FC<JsonModalProps> = ({
  isOpen,
  columnName,
  initialValue,
  onSave,
  onClose,
  readOnly = false,
  codec,
}) => {
  const { t } = useI18n();
  const formatJson = (val: any) => {
    try {
      if (typeof val === 'string') {
        return JSON.stringify(JSON.parse(val), null, 2);
      }
      return JSON.stringify(val, null, 2);
    } catch {
      return String(val || '{}');
    }
  };

  const [jsonText, setJsonText] = useState(codec ? codec.text(initialValue) : formatJson(initialValue));
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleSave = async () => {
    if (codec) {
      try {
        onSave(await codec.parse(jsonText));
        onClose();
      } catch (e) {
        setError(invokeErrorMessage(e, t('table.json.readFailed'), t));
      }
      return;
    }
    try {
      const parsed = JSON.parse(jsonText);
      onSave(parsed);
      onClose();
    } catch (e: any) {
      setError(t('table.json.invalidSyntax', { message: e.message }));
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(jsonText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Modal>
      <ModalPanel className="w-full max-w-xl bg-popover border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col text-popover-foreground">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between bg-background/60">
          <div className="flex items-center gap-2">
            <Code className="w-4 h-4 text-primary" />
            <span className="font-label text-xs font-bold text-foreground">
              {t(codec ? 'table.json.titleValue' : 'table.json.titleInspector', { column: columnName })}
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {error && (
            <div className="field-message p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2 font-label">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <textarea
            value={jsonText}
            onChange={(e) => {
              setJsonText(e.target.value);
              setError(null);
            }}
            rows={12}
            readOnly={readOnly}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            className="w-full p-3 bg-background border border-border rounded-xl font-mono text-data text-foreground focus:outline-none focus:border-primary resize-none leading-relaxed"
          />
        </div>

        <div className="px-4 py-3 border-t border-border bg-background/60 flex items-center justify-between">
          <button
            onClick={handleCopy}
            className="pressable flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-muted hover:bg-accent text-foreground text-xs font-label border border-border transition-colors"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? t('ui.copy.copied') : t('table.json.copy')}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="pressable px-3 py-1.5 rounded-lg hover:bg-accent text-muted-foreground text-xs transition-colors"
            >
              {readOnly ? t('common.actions.close') : t('common.actions.cancel')}
            </button>
            {!readOnly && (
              <button
                onClick={handleSave}
                className="pressable px-4 py-1.5 rounded-lg bg-primary hover:opacity-90 text-primary-foreground text-xs font-semibold shadow-md transition-colors"
              >
                {t('table.json.update')}
              </button>
            )}
          </div>
        </div>
      </ModalPanel>
    </Modal>
  );
};

export const JsonModal: React.FC<JsonModalProps> = (props) => (
  <OverlayPresence isOpen={props.isOpen}>
    <JsonModalBody {...props} />
  </OverlayPresence>
);
