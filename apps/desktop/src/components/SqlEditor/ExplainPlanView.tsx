import React from 'react';
import { ExplainPlanNode } from '../../types';
import { Network, Zap, Clock, Layers, Filter } from 'lucide-react';
import { useI18n } from '../../i18n';

interface ExplainPlanViewProps {
  planNode: ExplainPlanNode;
}

export const ExplainPlanView: React.FC<ExplainPlanViewProps> = ({ planNode }) => {
  const { t } = useI18n();
  const renderNode = (node: ExplainPlanNode, depth: number = 0) => {
    const getNodeTypeColor = (type: string) => {
      if (type.includes('Index')) return 'border-emerald-500/40 bg-emerald-950/20 text-emerald-300';
      if (type.includes('Seq Scan')) return 'border-rose-500/40 bg-rose-950/20 text-rose-300';
      if (type.includes('Join')) return 'border-purple-500/40 bg-purple-950/20 text-purple-300';
      return 'border-indigo-500/40 bg-indigo-950/20 text-indigo-300';
    };

    return (
      <div key={Math.random()} className="space-y-2" style={{ marginLeft: depth * 24 }}>
        <div
          className={`p-3 rounded-xl border font-mono text-xs shadow-md transition-all ${getNodeTypeColor(
            node.nodeType
          )}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm">{node.nodeType}</span>
              {node.relationName && (
                <span className="px-2 py-0.5 rounded bg-muted text-foreground border border-border font-semibold">
                  {t('editor.explain.on', { name: node.relationName })}
                </span>
              )}
              {node.indexName && (
                <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                  {t('editor.explain.using', { name: node.indexName })}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 text-[0.6875rem] text-muted-foreground font-mono">
              <span className="flex items-center gap-1">
                <Zap className="w-3 h-3 text-amber-400" />
                {t('editor.explain.cost', {
                  startup: node.startupCost.toFixed(2),
                  total: node.totalCost.toFixed(2),
                })}
              </span>
              <span className="flex items-center gap-1">
                <Clock className="w-3 h-3 text-primary" />
                {node.actualTotalTimeMs ? `${node.actualTotalTimeMs}ms` : <span className="font-label">{t('editor.explain.estimated')}</span>}
              </span>
              <span className="flex items-center gap-1">
                <Layers className="w-3 h-3 text-blue-400" />
                {t('editor.explain.rows', { rows: String(node.actualRows ?? node.planRows) })}
              </span>
            </div>
          </div>

          {node.indexCond && (
            <div className="mt-2 text-[0.6875rem] text-emerald-300/80 bg-background/80 p-1.5 rounded border border-border flex items-center gap-1">
              <Filter className="w-3 h-3 text-emerald-400 shrink-0" />
              <span>{t('editor.explain.indexCond', { condition: node.indexCond })}</span>
            </div>
          )}

          {node.filter && (
            <div className="mt-2 text-[0.6875rem] text-rose-300/80 bg-background/80 p-1.5 rounded border border-border flex items-center gap-1">
              <Filter className="w-3 h-3 text-rose-400 shrink-0" />
              <span>{t('editor.explain.filter', { condition: node.filter })}</span>
            </div>
          )}
        </div>

        {node.children && node.children.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  return (
    <div className="p-4 bg-background border border-border rounded-xl space-y-3 font-sans">
      <div className="flex items-center justify-between border-b border-border pb-2">
        <div className="flex items-center gap-2">
          <Network className="w-4 h-4 text-primary" />
          <span className="font-label text-xs font-bold text-foreground">
            {t('editor.explain.title')}
          </span>
        </div>
        <span className="text-[0.6875rem] font-label text-muted-foreground">
          {t('editor.explain.optimizer')}
        </span>
      </div>

      <div className="space-y-3 pt-2">{renderNode(planNode)}</div>
    </div>
  );
};
