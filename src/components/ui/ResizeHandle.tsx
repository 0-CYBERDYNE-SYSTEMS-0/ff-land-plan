import { useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface ResizeHandleProps {
  orientation: 'vertical' | 'horizontal';
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  /** Flip drag direction (true for left-edge handles on right-docked panes). */
  invert?: boolean;
  label: string;
  testId?: string;
  className?: string;
  onChange: (nextValue: number) => void;
  onReset?: () => void;
}

function clamp(v: number, min: number, max: number): number {
  const hi = Math.max(min, max);
  return v < min ? min : v > hi ? hi : v;
}

export function ResizeHandle({
  orientation,
  value,
  min,
  max,
  defaultValue,
  invert = false,
  label,
  testId,
  className,
  onChange,
  onReset,
}: ResizeHandleProps) {
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ pointerId: number; startCoord: number; startValue: number } | null>(null);
  const vertical = orientation === 'vertical';
  const clampedMax = Math.max(min, max);

  const handleReset = () => {
    const target = clamp(defaultValue, min, clampedMax);
    if (onReset) onReset();
    else onChange(target);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events in tests may not support capture.
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startCoord: vertical ? event.clientX : event.clientY,
      startValue: value,
    };
    setDragging(true);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    const coord = vertical ? event.clientX : event.clientY;
    const delta = (coord - drag.startCoord) * (invert ? -1 : 1);
    const next = Math.round(clamp(drag.startValue + delta, min, clampedMax));
    if (next !== value) onChange(next);
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    dragRef.current = null;
    setDragging(false);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 48 : 16;
    const sign = invert ? -1 : 1;
    if (vertical && event.key === 'ArrowRight') {
      event.preventDefault();
      onChange(Math.round(clamp(value + step * sign, min, clampedMax)));
    } else if (vertical && event.key === 'ArrowLeft') {
      event.preventDefault();
      onChange(Math.round(clamp(value - step * sign, min, clampedMax)));
    } else if (!vertical && event.key === 'ArrowDown') {
      event.preventDefault();
      onChange(Math.round(clamp(value + step * sign, min, clampedMax)));
    } else if (!vertical && event.key === 'ArrowUp') {
      event.preventDefault();
      onChange(Math.round(clamp(value - step * sign, min, clampedMax)));
    } else if (event.key === 'Home') {
      event.preventDefault();
      onChange(min);
    } else if (event.key === 'End') {
      event.preventDefault();
      onChange(clampedMax);
    } else if (event.key === 'Enter' || event.key === '0') {
      event.preventDefault();
      handleReset();
    }
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      data-testid={testId}
      aria-label={label}
      aria-orientation={orientation}
      aria-valuemin={min}
      aria-valuemax={clampedMax}
      aria-valuenow={Math.round(clamp(value, min, clampedMax))}
      title={`${label} (drag to resize · double-click to reset)`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        handleReset();
      }}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={onKeyDown}
      className={cn(
        'group relative flex shrink-0 select-none items-center justify-center touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/70',
        vertical ? 'w-3 cursor-col-resize' : 'h-3 cursor-row-resize',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'rounded-full transition-colors',
          vertical ? 'h-10 w-1' : 'h-1 w-12',
          dragging
            ? 'bg-primary'
            : 'bg-border/80 group-hover:bg-primary/70 group-focus-visible:bg-primary',
        )}
      />
    </div>
  );
}
