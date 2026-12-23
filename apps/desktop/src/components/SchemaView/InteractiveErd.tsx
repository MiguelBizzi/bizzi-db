import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Key,
  Link,
  Maximize2,
  Move,
  Network,
  RotateCcw,
  Search,
  Table as TableIcon,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { DatabaseSchema, TableSchema } from '../../types';
import { shortColumnType } from '../../lib/columnTypeDisplay';
import { knownRowCount } from '../../lib/format';
import { exportReveal } from '@db/core';
import { invokeErrorMessage } from '../../lib/invokeError';
import { useI18n } from '../../i18n';
import { toast } from '../../lib/toast';
import { buildErdEdges, type ErdEdge } from '../../lib/erdEdges';
import { erdExportFileName, saveErdPng, snapshotErdPng } from '../../lib/erdExport';
import {
  ERD_HEADER_HEIGHT,
  ERD_ROW_HEIGHT,
  layoutBounds,
  layoutErd,
  type ErdPoint,
} from '../../lib/erdLayout';
import {
  clearErdPositions,
  readErdPositions,
  writeErdPositions,
} from '../../lib/erdPositions';
import { columnKey, searchErd } from '../../lib/erdSearch';
import {
  ERD_DEFAULT_ZOOM,
  ERD_DETAIL_ZOOM,
  ERD_SKELETON_ZOOM,
  centerOnWorld,
  clampZoom,
  fitBounds,
  overviewLabelFontSize,
  panViewport,
  rectsIntersect,
  visibleWorldRect,
  wheelZoomFactor,
  zoomAtPoint,
  type ErdViewport,
} from '../../lib/erdViewport';

interface InteractiveErdProps {
  database: DatabaseSchema;
  onSelectTableData: (table: TableSchema) => void;
  onSelectTableSchema: (table: TableSchema) => void;
}

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function shouldPan(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('[data-erd-table]')) return false;
  if (target.closest('[data-erd-edge]')) return false;
  return Boolean(target.closest('[data-erd-canvas]'));
}

export const InteractiveErd: React.FC<InteractiveErdProps> = ({
  database,
  onSelectTableData,
  onSelectTableSchema,
}) => {
  const { t, systemFormat } = useI18n();
  const canvasRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const didFit = useRef(false);

  const [customPositions, setCustomPositions] = useState<Record<string, ErdPoint>>(() => {
    const storage = browserStorage();
    return storage ? readErdPositions(storage, database.id) : {};
  });
  const [viewport, setViewport] = useState<ErdViewport>({
    x: 0,
    y: 0,
    zoom: ERD_DEFAULT_ZOOM,
  });
  const [searchTerm, setSearchTerm] = useState('');
  const [hoveredTableId, setHoveredTableId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [draggingTable, setDraggingTable] = useState<{
    id: string;
    startX: number;
    startY: number;
    initialX: number;
    initialY: number;
  } | null>(null);
  const [panning, setPanning] = useState<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const [exporting, setExporting] = useState(false);
  const empty = database.tables.length === 0;
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  useEffect(() => {
    const storage = browserStorage();
    setCustomPositions(storage ? readErdPositions(storage, database.id) : {});
    didFit.current = false;
  }, [database.id]);

  const nodes = useMemo(
    () => layoutErd(database.tables, customPositions, database.dialect),
    [database.tables, customPositions, database.dialect]
  );
  const edges = useMemo(() => buildErdEdges(nodes, database.dialect), [nodes, database.dialect]);
  const bounds = useMemo(() => layoutBounds(nodes), [nodes]);
  const hits = useMemo(
    () => searchErd(database.tables, searchTerm),
    [database.tables, searchTerm]
  );
  const searchTableSet = useMemo(() => new Set(hits.tableIds), [hits.tableIds]);
  const searchColumnSet = useMemo(() => new Set(hits.columnKeys), [hits.columnKeys]);

  // Large schemas produce hundreds of thousands of DOM nodes; only mount what is on screen.
  const detailed = viewport.zoom >= ERD_DETAIL_ZOOM;
  const visibleRect = useMemo(
    () => visibleWorldRect(viewport, canvasSize, bounds),
    [viewport, canvasSize, bounds]
  );
  const visibleNodes = useMemo(
    () =>
      canvasSize.width === 0
        ? []
        : nodes.filter((node) =>
            rectsIntersect(visibleRect, {
              left: node.x,
              top: node.y,
              right: node.x + node.width,
              bottom: node.y + node.height,
            })
          ),
    [nodes, visibleRect, canvasSize.width]
  );
  const visibleEdges = useMemo(
    () =>
      canvasSize.width === 0
        ? []
        : edges.filter((edge) =>
            rectsIntersect(visibleRect, {
              left: Math.min(edge.source.x, edge.target.x),
              top: Math.min(edge.source.y, edge.target.y),
              right: Math.max(edge.source.x, edge.target.x),
              bottom: Math.max(edge.source.y, edge.target.y),
            })
          ),
    [edges, visibleRect, canvasSize.width]
  );

  const selectedEdge = edges.find((edge) => edge.id === selectedEdgeId) ?? null;

  const persistPositions = useCallback(
    (next: Record<string, ErdPoint>) => {
      const storage = browserStorage();
      if (!storage) return;
      if (Object.keys(next).length === 0) clearErdPositions(storage, database.id);
      else writeErdPositions(storage, database.id, next);
    },
    [database.id]
  );

  const measureCanvas = useCallback(() => {
    const el = canvasRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return null;
    return { width: rect.width, height: rect.height };
  }, []);

  useLayoutEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = () => {
      const rect = el.getBoundingClientRect();
      setCanvasSize((prev) =>
        prev.width === rect.width && prev.height === rect.height
          ? prev
          : { width: rect.width, height: rect.height }
      );
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, [empty]);

  useLayoutEffect(() => {
    if (didFit.current || nodes.length === 0) return;
    if (canvasSize.width < 8 || canvasSize.height < 8) return;
    const next = fitBounds(bounds, canvasSize);
    viewportRef.current = next;
    setViewport(next);
    didFit.current = true;
  }, [bounds, canvasSize, nodes.length]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const factor = wheelZoomFactor(event.deltaY, event.deltaMode);
      const current = viewportRef.current;
      const next = zoomAtPoint(current, current.zoom * factor, point);
      viewportRef.current = next;
      setViewport(next);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const layoutSnapshot = useRef({ nodes, bounds });
  layoutSnapshot.current = { nodes, bounds };

  const firstHitId = hits.tableIds[0];
  useEffect(() => {
    if (!searchTerm.trim() || !firstHitId) return;
    const { nodes: currentNodes, bounds: currentBounds } = layoutSnapshot.current;
    const node = currentNodes.find((item) => item.id === firstHitId);
    const size = measureCanvas();
    if (!node || !size) return;
    setViewport(
      centerOnWorld(
        viewportRef.current.zoom,
        { x: node.x + node.width / 2, y: node.y + node.height / 2 },
        currentBounds,
        size
      )
    );
  }, [searchTerm, firstHitId, measureCanvas]);

  const zoomTowardCenter = (nextZoom: number) => {
    const size = measureCanvas();
    const point = size
      ? { x: size.width / 2, y: size.height / 2 }
      : { x: 0, y: 0 };
    const next = zoomAtPoint(viewportRef.current, nextZoom, point);
    viewportRef.current = next;
    setViewport(next);
  };

  const handleFit = () => {
    const size = measureCanvas();
    if (!size) return;
    const next = fitBounds(bounds, size);
    viewportRef.current = next;
    setViewport(next);
  };

  const handleResetLayout = () => {
    setCustomPositions({});
    persistPositions({});
    didFit.current = false;
  };

  const handleExport = async () => {
    if (!worldRef.current || exporting) return;
    setExporting(true);
    try {
      const dataUrl = await snapshotErdPng(worldRef.current);
      const savedPath = await saveErdPng(dataUrl, erdExportFileName(database.name), t);
      if (savedPath) {
        toast.success(t('schema.erd.saved', { path: savedPath }), 8000, {
          label: t('export.showInFolder'),
          run: () => {
            exportReveal(savedPath).catch((error: unknown) =>
              toast.error(
                t('export.openFolderFailed', {
                  reason: invokeErrorMessage(error, t('export.unknownError'), t),
                })
              )
            );
          },
        });
      }
    } catch (error) {
      toast.error(
        t('schema.erd.exportFailed', {
          reason: invokeErrorMessage(error, t('export.unknownError'), t),
        })
      );
    } finally {
      setExporting(false);
    }
  };

  const handleTablePointerDown = (
    event: React.PointerEvent,
    tableId: string,
    currentX: number,
    currentY: number
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    setPanning(null);
    setDraggingTable({
      id: tableId,
      startX: event.clientX,
      startY: event.clientY,
      initialX: currentX,
      initialY: currentY,
    });
  };

  const handleCanvasPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0 || draggingTable) return;
    if (!shouldPan(event.target)) return;
    setSelectedEdgeId(null);
    setPanning({
      startX: event.clientX,
      startY: event.clientY,
      originX: viewport.x,
      originY: viewport.y,
    });
  };

  useEffect(() => {
    if (!draggingTable && !panning) return;

    const onMove = (event: PointerEvent) => {
      if (draggingTable) {
        const dx = (event.clientX - draggingTable.startX) / viewport.zoom;
        const dy = (event.clientY - draggingTable.startY) / viewport.zoom;
        setCustomPositions((prev) => ({
          ...prev,
          [draggingTable.id]: {
            x: draggingTable.initialX + dx,
            y: draggingTable.initialY + dy,
          },
        }));
        return;
      }
      if (panning) {
        setViewport(
          panViewport(
            { x: panning.originX, y: panning.originY, zoom: viewport.zoom },
            event.clientX - panning.startX,
            event.clientY - panning.startY
          )
        );
      }
    };

    const onUp = (event: PointerEvent) => {
      if (draggingTable) {
        const dx = (event.clientX - draggingTable.startX) / viewport.zoom;
        const dy = (event.clientY - draggingTable.startY) / viewport.zoom;
        const point = {
          x: draggingTable.initialX + dx,
          y: draggingTable.initialY + dy,
        };
        setCustomPositions((prev) => {
          const next = { ...prev, [draggingTable.id]: point };
          persistPositions(next);
          return next;
        });
        setDraggingTable(null);
      }
      setPanning(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [draggingTable, panning, persistPositions, viewport.zoom]);

  const isEdgeHot = (edge: ErdEdge) => {
    if (selectedEdgeId === edge.id) return true;
    if (hoveredTableId && (edge.sourceTableId === hoveredTableId || edge.targetTableId === hoveredTableId)) {
      return true;
    }
    return false;
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-background overflow-hidden font-sans select-none text-foreground">
      <div className="p-3 bg-card border-b border-border flex flex-wrap items-center justify-between gap-2 shrink-0 font-label text-xs">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 font-bold text-foreground">
            <Network className="w-4 h-4 text-primary" />
            <span>{t('schema.erd.title')}</span>
          </div>
          <span className="text-[0.6875rem] px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 font-mono font-semibold">
            {t('schema.erd.summary', {
              tables: t('schema.erd.tables', {
                count: database.tables.length,
                amount: String(database.tables.length),
              }),
              relationships: t('schema.erd.relationships', {
                count: edges.length,
                amount: String(edges.length),
              }),
            })}
          </span>
          <span
            className="hidden sm:block min-w-0 truncate text-[0.625rem] text-muted-foreground font-sans italic"
            title={t('schema.erd.panHint')}
          >
            {t('schema.erd.panHint')}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {Object.keys(customPositions).length > 0 && (
            <button
              onClick={handleResetLayout}
              title={t('schema.erd.resetTitle')}
              className="flex items-center gap-1 px-2 py-1 rounded bg-muted hover:bg-accent text-foreground text-xs transition-colors border border-border"
            >
              <RotateCcw className="w-3 h-3 text-primary" />
              <span>{t('schema.erd.resetLayout')}</span>
            </button>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-muted-foreground" />
            <input
              type="text"
              placeholder={t('schema.erd.findPlaceholder')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-8 pr-3 py-1 bg-background border border-border rounded-lg text-xs font-mono placeholder:font-label text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary w-48"
            />
          </div>

          <div className="flex items-center gap-1 bg-background border border-border rounded-lg p-1">
            <button
              onClick={() => zoomTowardCenter(viewport.zoom - 0.1)}
              className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground"
              title={t('schema.erd.zoomOut')}
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[0.625rem] w-12 text-center font-mono">
              {Math.round(clampZoom(viewport.zoom) * 100)}%
            </span>
            <button
              onClick={() => zoomTowardCenter(viewport.zoom + 0.1)}
              className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground"
              title={t('schema.erd.zoomIn')}
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleFit}
              className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground"
              title={t('schema.erd.fit')}
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={handleExport}
            disabled={empty || exporting}
            title={t('schema.erd.exportTitle')}
            className="flex items-center gap-1 px-2 py-1 rounded bg-muted hover:bg-accent text-foreground text-xs transition-colors border border-border disabled:opacity-50"
          >
            <Download className="w-3 h-3" />
            <span>{exporting ? t('schema.erd.exporting') : 'PNG'}</span>
          </button>
        </div>
      </div>

      {empty ? (
        <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
          {t('schema.erd.empty')}
        </div>
      ) : (
        <div
          ref={canvasRef}
          data-erd-canvas
          style={
            viewport.zoom >= 0.3
              ? {
                  backgroundImage:
                    'radial-gradient(circle, color-mix(in oklch, var(--muted-foreground) 22%, transparent) 1px, transparent 1px)',
                  backgroundSize: `${24 * viewport.zoom}px ${24 * viewport.zoom}px`,
                  backgroundPosition: `${viewport.x}px ${viewport.y}px`,
                }
              : undefined
          }
          className={`flex-1 relative overflow-hidden bg-background ${
            panning ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          onPointerDown={handleCanvasPointerDown}
        >
          <div
            className="absolute origin-top-left"
            style={{
              transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
            }}
          >
            <div
              ref={worldRef}
              className="relative bg-background"
              style={{ width: bounds.width, height: bounds.height }}
            >
              <svg
                className="absolute inset-0"
                width={bounds.width}
                height={bounds.height}
                viewBox={`${bounds.minX} ${bounds.minY} ${bounds.width} ${bounds.height}`}
                overflow="visible"
              >
                <defs>
                  <marker
                    id="erd-arrow"
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto"
                  >
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--muted-foreground)" />
                  </marker>
                  <marker
                    id="erd-arrow-hot"
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto"
                  >
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--primary)" />
                  </marker>
                </defs>
                {visibleEdges.map((edge) => {
                  const hot = isEdgeHot(edge);
                  return (
                    <g key={edge.id} data-erd-edge>
                      {detailed && (
                        <path
                          d={edge.path}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={14}
                          className="cursor-pointer"
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedEdgeId(edge.id);
                          }}
                        />
                      )}
                      {detailed ? (
                        <path
                          d={edge.path}
                          fill="none"
                          stroke={hot ? 'var(--primary)' : 'var(--border)'}
                          strokeWidth={hot ? 2.5 : 1.6}
                          markerEnd={hot ? 'url(#erd-arrow-hot)' : 'url(#erd-arrow)'}
                          className="pointer-events-none transition-[stroke,stroke-width]"
                        />
                      ) : (
                        <path
                          d={edge.path}
                          fill="none"
                          stroke={hot ? 'var(--primary)' : 'var(--muted-foreground)'}
                          strokeOpacity={hot ? 1 : 0.3}
                          strokeWidth={hot ? 2 : 1}
                          vectorEffect="non-scaling-stroke"
                          className="pointer-events-none"
                        />
                      )}
                    </g>
                  );
                })}
              </svg>

              {visibleNodes.map((node) => {
                const isHovered = hoveredTableId === node.id;
                const isDraggingThis = draggingTable?.id === node.id;
                const searchHit = searchTableSet.has(node.id);
                const edgeHit =
                  selectedEdge?.sourceTableId === node.id ||
                  selectedEdge?.targetTableId === node.id;

                if (!detailed) {
                  const label =
                    node.table.schema !== 'public'
                      ? `${node.table.schema}.${node.table.name}`
                      : node.table.name;
                  const emphasized = isHovered || searchHit || edgeHit;
                  const z = clampZoom(viewport.zoom);
                  const skeleton = z >= ERD_SKELETON_ZOOM;
                  const headerHeight = skeleton
                    ? Math.min(node.height * 0.4, Math.max(ERD_HEADER_HEIGHT, 22 / z))
                    : node.height;
                  // Skeleton headers mirror the detailed one (icon + left-aligned name) at one
                  // font size per zoom level, so cards line up instead of varying by name length.
                  const fontSize = skeleton
                    ? Math.min(8.5 / z, headerHeight * 0.38)
                    : overviewLabelFontSize(label, z, {
                        width: node.width,
                        height: headerHeight,
                      });
                  const hairline = Math.min(8, 1.25 / z);
                  return (
                    <div
                      key={node.id}
                      data-erd-overview
                      onMouseEnter={() => setHoveredTableId(node.id)}
                      onMouseLeave={() => setHoveredTableId(null)}
                      onDoubleClick={() => {
                        const size = measureCanvas();
                        if (!size) return;
                        const next = centerOnWorld(
                          1,
                          { x: node.x + node.width / 2, y: node.y + node.height / 2 },
                          bounds,
                          size
                        );
                        viewportRef.current = next;
                        setViewport(next);
                      }}
                      title={label}
                      style={{
                        left: node.x - bounds.minX,
                        top: node.y - bounds.minY,
                        width: node.width,
                        height: node.height,
                        borderWidth: hairline,
                        borderColor: emphasized
                          ? undefined
                          : 'color-mix(in oklch, var(--muted-foreground) 40%, var(--border))',
                        boxShadow: emphasized
                          ? `0 0 0 ${3 / z}px color-mix(in oklch, var(--primary) 35%, transparent)`
                          : undefined,
                      }}
                      className={`absolute z-10 flex flex-col overflow-hidden rounded-[16px] border ${
                        skeleton ? 'bg-card' : 'bg-muted'
                      } ${
                        emphasized ? 'border-primary z-20' : ''
                      }`}
                    >
                      <div
                        style={{ height: headerHeight, fontSize }}
                        className={`flex shrink-0 items-center whitespace-nowrap font-mono leading-none ${
                          skeleton
                            ? 'gap-[0.5em] border-b border-border bg-background px-[0.7em] font-semibold'
                            : 'justify-center px-[8px] font-bold'
                        } ${emphasized ? 'text-primary' : 'text-foreground'}`}
                      >
                        {skeleton && (
                          <TableIcon
                            style={{ width: '1.15em', height: '1.15em' }}
                            className="shrink-0 text-primary"
                          />
                        )}
                        <span className="min-w-0 truncate">{label}</span>
                      </div>
                      {skeleton && (
                        <div className="flex-1 overflow-hidden px-[12px] pt-[4px]">
                          {node.visibleColumns.map((col, index) => (
                            <div
                              key={col.name}
                              style={{ height: ERD_ROW_HEIGHT }}
                              className="flex items-center gap-[8px]"
                            >
                              <div
                                className={`h-[8px] w-[8px] shrink-0 rounded-[8px] ${
                                  col.isPrimary || col.foreignKey
                                    ? 'bg-primary/70'
                                    : 'bg-transparent'
                                }`}
                              />
                              <div
                                style={{
                                  width: `${34 + ((index * 37 + col.name.length * 13) % 40)}%`,
                                }}
                                className="h-[8px] rounded-full bg-accent"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                }

                return (
                  <div
                    key={node.id}
                    data-erd-table
                    onMouseEnter={() => setHoveredTableId(node.id)}
                    onMouseLeave={() => setHoveredTableId(null)}
                    style={{
                      left: node.x - bounds.minX,
                      top: node.y - bounds.minY,
                      width: node.width,
                      height: node.height,
                    }}
                    className={`absolute rounded-[16px] border shadow-xl bg-card overflow-hidden z-10 flex flex-col ${
                      isDraggingThis
                        ? 'border-primary shadow-primary/20 ring-2 ring-primary/50 z-30 cursor-grabbing'
                        : edgeHit
                        ? 'border-primary ring-2 ring-primary/40 z-20'
                        : searchHit
                        ? 'border-primary ring-2 ring-primary/25 z-20'
                        : isHovered
                        ? 'border-primary shadow-primary/15 ring-1 ring-primary/30 z-20'
                        : 'border-border'
                    }`}
                  >
                    <div
                      onPointerDown={(event) =>
                        handleTablePointerDown(event, node.id, node.x, node.y)
                      }
                      className="h-[40px] shrink-0 px-[10px] bg-background border-b border-border flex items-center justify-between cursor-grab active:cursor-grabbing hover:bg-accent/80 transition-colors touch-none"
                    >
                      <div className="flex items-center gap-[8px] min-w-0">
                        <Move className="w-[14px] h-[14px] text-muted-foreground shrink-0" />
                        <TableIcon className="w-[16px] h-[16px] text-primary shrink-0" />
                        <span className="font-mono text-[12px] leading-[16px] font-bold text-foreground truncate">
                          {node.table.schema !== 'public'
                            ? `${node.table.schema}.${node.table.name}`
                            : node.table.name}
                        </span>
                      </div>
                      {knownRowCount(node.table.rowCount) !== null && (
                        <span className="text-[10px] font-mono text-muted-foreground shrink-0 ml-[8px]">
                          {t('schema.erd.rows', { amount: systemFormat.number(node.table.rowCount) })}
                        </span>
                      )}
                    </div>

                    <>
                    <div className="px-[8px] font-mono text-[11px] shrink-0">
                      {node.visibleColumns.map((col) => {
                        const nullable = col.isNullable !== false;
                        const highlighted = searchColumnSet.has(
                          columnKey(node.table.id, col.name)
                        );
                        return (
                          <div
                            key={col.name}
                            className={`flex items-center gap-[6px] h-[22px] px-[4px] rounded-[4px] ${
                              highlighted ? 'bg-primary/10' : 'hover:bg-accent'
                            }`}
                          >
                            {col.isPrimary ? (
                              <Key className="w-[12px] h-[12px] text-amber-400 shrink-0" />
                            ) : col.foreignKey ? (
                              <Link className="w-[12px] h-[12px] text-primary shrink-0" />
                            ) : (
                              <div className="w-[12px] h-[12px] shrink-0" />
                            )}
                            <span
                              className={`truncate min-w-0 ${
                                nullable ? 'text-muted-foreground' : 'text-foreground'
                              }`}
                            >
                              {col.name}
                              {nullable ? (
                                <span className="text-muted-foreground dark:text-muted-foreground/70">?</span>
                              ) : null}
                            </span>
                            <span
                              className="ml-auto shrink-0 min-w-[72px] text-right text-[10px] text-muted-foreground font-sans tabular-nums"
                              title={col.type}
                            >
                              {shortColumnType(col.type)}
                            </span>
                          </div>
                        );
                      })}
                      {node.overflowCount > 0 && (
                        <div className="h-[20px] px-[4px] text-[10px] font-label text-muted-foreground">
                          {t('schema.erd.more', { amount: String(node.overflowCount) })}
                        </div>
                      )}
                    </div>

                    <div className="mt-auto h-[36px] px-[6px] bg-background/80 border-t border-border flex items-center justify-between text-[10px] font-label shrink-0">
                      <button
                        onClick={() => onSelectTableData(node.table)}
                        className="px-[8px] py-[4px] rounded-[4px] bg-muted hover:bg-accent text-primary transition-colors border border-border"
                      >
                        {t('schema.erd.viewData')}
                      </button>
                      <button
                        onClick={() => onSelectTableSchema(node.table)}
                        className="px-[8px] py-[4px] rounded-[4px] bg-muted hover:bg-accent text-primary transition-colors border border-border"
                      >
                        {t('schema.erd.editSchema')}
                      </button>
                    </div>
                    </>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
