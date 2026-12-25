import type { ReactNode } from 'react';
import { getCropArtCell, markCropArtError, useCropArt } from '@/lib/cropArt';
import { cn } from '@/lib/utils';
import type { Crop } from '@/types';

export interface CropIllustrationProps {
  crop: Pick<Crop, 'id' | 'isCustom' | 'slug'>;
  className?: string;
  fallback: ReactNode;
}

export function CropIllustration({ crop, className, fallback }: CropIllustrationProps) {
  const { status, manifest, atlasUrl } = useCropArt();
  const cell = status === 'ready' && manifest && atlasUrl ? getCropArtCell(manifest, crop) : null;

  if (!cell || !manifest || !atlasUrl) {
    return <>{fallback}</>;
  }

  const atlasW = manifest.cols * manifest.cellPx;
  const atlasH = manifest.rows * manifest.cellPx;
  const innerPx = manifest.cellPx - 2 * manifest.insetPx;
  const srcX = cell.col * manifest.cellPx + manifest.insetPx;
  const srcY = cell.row * manifest.cellPx + manifest.insetPx;

  return (
    <span
      aria-hidden="true"
      className={cn('relative inline-block overflow-hidden', className)}
    >
      <img
        src={atlasUrl}
        alt=""
        aria-hidden="true"
        draggable={false}
        onError={markCropArtError}
        className="pointer-events-none absolute max-w-none select-none"
        style={{
          width: `${(atlasW / innerPx) * 100}%`,
          height: `${(atlasH / innerPx) * 100}%`,
          left: `${(-srcX / innerPx) * 100}%`,
          top: `${(-srcY / innerPx) * 100}%`,
        }}
      />
    </span>
  );
}
