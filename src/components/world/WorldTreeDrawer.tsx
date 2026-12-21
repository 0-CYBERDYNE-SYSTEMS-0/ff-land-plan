import { useState } from 'react';
import { AlertTriangle, ArrowUpRight, FolderTree, Layers, X } from 'lucide-react';

import { ResizeHandle } from '@/components/ui/ResizeHandle';
import { archetypes } from '@/creative/archetypes';
import { PANE_SPECS } from '@/lib/paneLayout';
import type { EnvironmentTreeNode } from '@/types';

export interface WorldTreeDrawerProps {
  open: boolean;
  nodes: EnvironmentTreeNode[];
  activeEnvironmentId: string | null;
  onSelectEnvironment: (environmentId: string) => void;
  onClose: () => void;
  studioMode?: boolean;
  onLoadMasterCompound?: () => void;
  topPx?: number;
  bottomPx?: number;
  leftPx?: number;
  widthPx?: number;
  maxWidthPx?: number;
  resizable?: boolean;
  onWidthChange?: (nextWidth: number) => void;
  onWidthReset?: () => void;
}

function fmtM(v: number): string {
  const r = Math.round(v * 100) / 100;
  return Number.isInteger(r) ? `${r}` : r.toFixed(2).replace(/0$/, '');
}

function countTreeNodes(nodes: readonly EnvironmentTreeNode[]): number {
  let total = 0;
  for (const node of nodes) {
    total += 1 + countTreeNodes(node.children);
  }
  return total;
}

function hasZeroBasedDepth(nodes: readonly EnvironmentTreeNode[]): boolean {
  for (const node of nodes) {
    if (node.depth === 0) return true;
    if (hasZeroBasedDepth(node.children)) return true;
  }
  return false;
}

function maxTreeDepth(nodes: readonly EnvironmentTreeNode[], zeroBasedDepth: boolean): number {
  let max = 0;
  for (const node of nodes) {
    const d = Math.max(1, Math.min(4, zeroBasedDepth ? node.depth + 1 : node.depth));
    if (d > max) max = d;
    const childMax = maxTreeDepth(node.children, zeroBasedDepth);
    if (childMax > max) max = childMax;
  }
  return max;
}

interface TreeBranchProps {
  node: EnvironmentTreeNode;
  zeroBasedDepth: boolean;
  activeEnvironmentId: string | null;
  onSelectEnvironment: (environmentId: string) => void;
}

function TreeBranch({
  node,
  zeroBasedDepth,
  activeEnvironmentId,
  onSelectEnvironment,
}: TreeBranchProps) {
  const { environment, plantedCount, equipmentCount, alerts, children } = node;
  const displayDepth = Math.max(1, Math.min(4, zeroBasedDepth ? node.depth + 1 : node.depth));
  const isActive = activeEnvironmentId === environment.id;
  const archetypeLabel = archetypes[environment.archetype]?.label ?? environment.archetype;
  const errorCount = alerts.filter((a) => a.severity === 'error').length;
  const warningCount = alerts.filter((a) => a.severity === 'warning').length;

  return (
    <li className="flex flex-col gap-1">
      <div
        className={`group rounded-lg border px-2 py-1.5 transition-colors ${
          isActive
            ? 'border-primary/70 bg-primary/10'
            : 'border-border/60 bg-background/75 hover:border-border hover:bg-accent/50'
        }`}
      >
        <div className="flex items-start justify-between gap-1.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-[9px] font-semibold text-muted-foreground">
                L{displayDepth}
              </span>
              <span className="truncate text-[11px] font-semibold text-foreground">
                {environment.label}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
              <span className="rounded-full border border-border/70 bg-muted/60 px-1.5 py-0.25 text-[9px] font-medium text-foreground/85">
                {archetypeLabel}
              </span>
              <span className="tabular-nums">
                {fmtM(environment.widthM)}×{fmtM(environment.heightM)} m
              </span>
              <span className="tabular-nums">· {plantedCount} planted</span>
              {equipmentCount > 0 && (
                <span className="tabular-nums">· {equipmentCount} gear</span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onSelectEnvironment(environment.id)}
            aria-label={`Jump to ${environment.label}`}
            className={`flex shrink-0 items-center gap-0.5 rounded-md border px-1.5 py-1 text-[10px] font-medium transition-colors ${
              isActive
                ? 'border-primary/50 bg-primary/15 text-primary'
                : 'border-border/70 bg-background text-foreground hover:bg-accent'
            }`}
          >
            <span>{isActive ? 'Here' : 'Jump'}</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>

        {(errorCount > 0 || warningCount > 0) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            {errorCount > 0 && (
              <span
                title={alerts.filter((a) => a.severity === 'error').map((a) => a.label).join(', ')}
                className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-red-700 dark:text-red-300"
              >
                <AlertTriangle className="h-2.5 w-2.5" />
                {errorCount} {errorCount === 1 ? 'error' : 'errors'}
              </span>
            )}
            {warningCount > 0 && (
              <span
                title={alerts.filter((a) => a.severity === 'warning').map((a) => a.label).join(', ')}
                className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-300"
              >
                <AlertTriangle className="h-2.5 w-2.5" />
                {warningCount} {warningCount === 1 ? 'warning' : 'warnings'}
              </span>
            )}
          </div>
        )}
      </div>

      {children.length > 0 && (
        <ul className="ml-2.5 flex flex-col gap-1 border-l border-border/60 pl-2">
          {children.map((child) => (
            <TreeBranch
              key={child.environment.id}
              node={child}
              zeroBasedDepth={zeroBasedDepth}
              activeEnvironmentId={activeEnvironmentId}
              onSelectEnvironment={onSelectEnvironment}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function WorldTreeDrawer({
  open,
  nodes,
  activeEnvironmentId,
  onSelectEnvironment,
  onClose,
  studioMode = false,
  onLoadMasterCompound,
  topPx = 56,
  bottomPx = 72,
  leftPx,
  widthPx = PANE_SPECS.worldTreeWidthPx.default,
  maxWidthPx = PANE_SPECS.worldTreeWidthPx.max,
  resizable = false,
  onWidthChange,
  onWidthReset,
}: WorldTreeDrawerProps) {
  const [confirmLoad, setConfirmLoad] = useState(false);

  if (!open) return null;

  const totalCount = countTreeNodes(nodes);
  const zeroBasedDepth = hasZeroBasedDepth(nodes);
  const maxDepth = maxTreeDepth(nodes, zeroBasedDepth);

  const resolvedLeft = leftPx ?? (studioMode ? 64 : 12);

  return (
    <aside
      data-testid="world-tree-drawer"
      aria-label="World hierarchy tree"
      style={{
        top: `${topPx}px`,
        left: `${resolvedLeft}px`,
        width: `${widthPx}px`,
        maxWidth: `calc(100% - ${resolvedLeft + 12}px)`,
        maxHeight: `calc(100% - ${topPx + bottomPx}px)`,
      }}
      className="pointer-events-auto absolute z-20 flex flex-col overflow-hidden rounded-xl border border-border/80 bg-background/95 text-xs shadow-2xl backdrop-blur-md"
    >
      {resizable && onWidthChange && (
        <ResizeHandle
          orientation="vertical"
          value={widthPx}
          min={PANE_SPECS.worldTreeWidthPx.min}
          max={maxWidthPx}
          defaultValue={PANE_SPECS.worldTreeWidthPx.default}
          label="Resize World Tree drawer"
          testId="world-tree-resize-handle"
          className="absolute inset-y-0 right-0 z-10 w-2.5"
          onChange={onWidthChange}
          onReset={onWidthReset}
        />
      )}
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <FolderTree className="h-3.5 w-3.5 shrink-0 text-primary" />
          <h2 className="truncate text-sm font-semibold text-foreground">World Tree</h2>
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">
            {totalCount}
          </span>
          {totalCount > 0 && (
            <span className="shrink-0 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-sky-800 dark:text-sky-200">
              Max L{maxDepth}/4
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close world tree"
          className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5">
        {nodes.length === 0 ? (
          <p className="py-4 text-center text-[11px] text-muted-foreground">
            No worlds found in this farm yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {nodes.map((node) => (
              <TreeBranch
                key={node.environment.id}
                node={node}
                zeroBasedDepth={zeroBasedDepth}
                activeEnvironmentId={activeEnvironmentId}
                onSelectEnvironment={onSelectEnvironment}
              />
            ))}
          </ul>
        )}
      </div>

      {onLoadMasterCompound && (
        <div className="border-t border-border/70 bg-muted/20 p-2.5">
          {!confirmLoad ? (
            <button
              type="button"
              data-testid="world-tree-load-compound"
              onClick={() => setConfirmLoad(true)}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2.5 text-[11px] font-semibold text-foreground transition-colors hover:bg-primary/20"
            >
              <Layers className="h-3.5 w-3.5 text-primary" />
              <span>Load 3-Level Master Compound</span>
            </button>
          ) : (
            <div className="flex flex-col gap-1.5">
              <p className="text-[10px] font-medium text-amber-800 dark:text-amber-200">
                Replace current farm worlds with the 3-level showcase compound?
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmLoad(false)}
                  className="h-7 rounded-md border border-border/80 bg-background text-[11px] font-medium text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmLoad(false);
                    onLoadMasterCompound();
                  }}
                  className="h-7 rounded-md bg-primary text-[11px] font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  Confirm Replace
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
