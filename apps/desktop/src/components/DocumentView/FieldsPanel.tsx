import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Loader2, RefreshCw, X } from 'lucide-react';
import { documentsSampleFields } from '@db/core';
import type { FieldSample, Namespace } from '@db/shared';
import { bsonAliasLabel } from '../../lib/document/docTree';
import { invokeErrorMessage } from '../../lib/invokeError';
import { fade } from '../../lib/motion';
import { useI18n } from '../../i18n';
import { TypeBadge, toneVar } from './TypeBadge';

const SAMPLE_SIZE = 200;

interface FieldsPanelProps {
  connectionId: string;
  ns: Namespace;
  onPickPath: (path: string) => void;
  onClose: () => void;
}

type SampleState =
  | { status: 'loading' }
  | { status: 'ready'; sample: FieldSample }
  | { status: 'error'; error: unknown };

/** Field paths seen in a random sample of the collection, with their type mix and presence. */
export function FieldsPanel({ connectionId, ns, onPickPath, onClose }: FieldsPanelProps) {
  const { t, format } = useI18n();
  const [state, setState] = useState<SampleState>({ status: 'loading' });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    documentsSampleFields(connectionId, ns, SAMPLE_SIZE).then(
      (sample) => !cancelled && setState({ status: 'ready', sample }),
      (error: unknown) => !cancelled && setState({ status: 'error', error }),
    );
    return () => {
      cancelled = true;
    };
  }, [connectionId, ns.database, ns.collection, revision]);

  return (
    <motion.aside
      variants={fade}
      initial="initial"
      animate="animate"
      exit="exit"
      className="w-72 shrink-0 border-l border-border bg-card/60 flex flex-col min-h-0"
      aria-label={t('document.fields.title')}
    >
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
        <span className="text-xs font-semibold text-foreground">{t('document.fields.title')}</span>
        {state.status === 'ready' && (
          <span className="text-[0.6875rem] text-muted-foreground">
            {t('document.fields.sampled', { amount: format.number(state.sample.sampled) })}
          </span>
        )}
        <button
          type="button"
          onClick={() => setRevision((r) => r + 1)}
          disabled={state.status === 'loading'}
          title={t('document.fields.sampleAgain')}
          aria-label={t('document.fields.sampleAgain')}
          className="ml-auto p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-40"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onClose}
          title={t('document.fields.close')}
          aria-label={t('document.fields.close')}
          className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-2">
        {state.status === 'loading' && (
          <div className="flex items-center gap-2 p-2 text-xs text-muted-foreground">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t('document.fields.sampling', { amount: String(SAMPLE_SIZE) })}
          </div>
        )}
        {state.status === 'error' && <p className="p-2 text-xs text-red-400 break-words">{invokeErrorMessage(state.error, t('document.fields.sampleFailed'), t)}</p>}
        {state.status === 'ready' && state.sample.fields.length === 0 && (
          <p className="p-2 text-xs text-muted-foreground">{t('document.fields.noDocuments')}</p>
        )}
        {state.status === 'ready' && (
          <ul className="space-y-0.5">
            {state.sample.fields.map((field) => (
              <FieldItem
                key={field.path}
                path={field.path}
                types={field.types}
                presentIn={field.presentIn}
                sampled={state.sample.sampled}
                onPick={onPickPath}
              />
            ))}
          </ul>
        )}
      </div>
      <p className="px-3 py-2 border-t border-border text-[0.6875rem] text-muted-foreground">
        {t('document.fields.pickHint')}
      </p>
    </motion.aside>
  );
}

interface FieldItemProps {
  path: string;
  types: [string, number][];
  presentIn: number;
  sampled: number;
  onPick: (path: string) => void;
}

function FieldItem({ path, types, presentIn, sampled, onPick }: FieldItemProps) {
  const { t } = useI18n();
  const presence = sampled > 0 ? Math.round((presentIn / sampled) * 100) : 0;
  const labelled = types.map(([alias, count]) => [bsonAliasLabel(alias), count] as const);
  const depth = path.split('.').length - 1;
  return (
    <li>
      <button
        type="button"
        onClick={() => onPick(path)}
        title={t('document.fields.filterOn', { path })}
        className="w-full text-left rounded-lg px-2 py-1.5 hover:bg-accent/60 transition-colors space-y-1"
      >
        <div className="flex items-center gap-2" style={{ paddingLeft: depth * 10 }}>
          <span className="font-mono text-xs text-foreground truncate min-w-0">{path}</span>
          <span className="ml-auto shrink-0 text-[0.625rem] tabular-nums text-muted-foreground">{presence}%</span>
        </div>
        <div className="flex h-1.5 rounded-full overflow-hidden bg-muted" style={{ marginLeft: depth * 10 }}>
          {labelled.map(([label, count], i) => (
            <span
              key={i}
              title={`${label}: ${count}`}
              style={{
                width: `${(count / Math.max(1, presentIn)) * 100}%`,
                backgroundColor: toneVar(label),
              }}
            />
          ))}
        </div>
        <div className="flex flex-wrap gap-1" style={{ paddingLeft: depth * 10 }}>
          {labelled.map(([label], i) => (
            <TypeBadge key={i} label={label} size="interface" />
          ))}
        </div>
      </button>
    </li>
  );
}
