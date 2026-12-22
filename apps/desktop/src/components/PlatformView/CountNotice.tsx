import { useI18n } from '../../i18n';
import type { CountedSection } from '../../lib/platformCards';
import { metricValue, sectionError } from '../../lib/platformOverview';
import { ErrorNotice } from '../ui/ErrorNotice';
import { Note } from './parts';

interface CountNoticeProps extends CountedSection {
  /** The metric with the planner's estimate. */
  estimate: string;
  what: 'users' | 'files';
}

/** Says why a large table has no exact figures, with PostgreSQL's estimate when there is one. */
export function CountNotice({ section, state, error, estimate, what }: CountNoticeProps) {
  const { t, format } = useI18n();
  if (!section || state === 'counted') return null;
  const rows = metricValue(section, estimate);
  return (
    <>
      <Note>
        {t(state === 'counting' ? 'platform.counting' : state === 'tooLarge' ? 'platform.tooLarge' : 'platform.uncounted')}
        {rows !== undefined && ` ${t(`platform.estimate.${what}`, { amount: format.number(rows) })}`}
      </Note>
      {error !== undefined && <ErrorNotice className="text-destructive" message={sectionError(error, t)} />}
    </>
  );
}
