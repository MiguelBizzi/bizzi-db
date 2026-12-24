import { motion } from 'motion/react';
import { AlertTriangle, CheckCircle } from 'lucide-react';
import { fade } from '../../lib/motion';
import type { StatementOutcome } from '../../lib/statementOutcome';
import type { QueryExecutionResult } from '../../types';

/** Takes the grid's place for a statement that has no rows to show. */
export function StatementOutcomePanel({
  outcome,
  result,
}: {
  outcome: StatementOutcome;
  result: QueryExecutionResult;
}) {
  const isWarning = outcome.tone === 'warning';
  const Icon = isWarning ? AlertTriangle : CheckCircle;
  return (
    <motion.div
      role="status"
      variants={fade}
      initial="initial"
      animate="animate"
      className="flex-1 min-h-0 overflow-auto bg-background p-4"
    >
      <div className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-4 py-3">
        <Icon
          aria-hidden
          className={`w-5 h-5 shrink-0 ${isWarning ? 'text-amber-400' : 'text-emerald-400'}`}
        />
        <span className="text-sm font-semibold text-foreground select-text">{outcome.message}</span>
        <span className="ml-auto text-[0.6875rem] font-mono text-muted-foreground whitespace-nowrap">
          {`${result.executionTimeMs}ms`}
        </span>
      </div>
    </motion.div>
  );
}
