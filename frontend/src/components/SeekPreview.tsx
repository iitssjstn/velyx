import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { formatClock } from '../lib/format';
import { thumbnailTile, type ThumbnailInfo } from '../lib/thumbnails';

/** Shown at this width (the pictures are made 240 wide). */
const SHOWN_WIDTH = 192;
const px = (n: number) => `${Math.round(n * 10) / 10}px`;

/**
 * Above the seek bar while the pointer is on it (or drags it): the picture at that time, when the
 * server made the preview pictures of this file, and the time. Without pictures only the time.
 */
export function SeekPreview({ fileId, x, width, time }: { fileId: number | undefined; x: number; width: number; time: number }) {
  // Asked the first time someone points at the seek bar; the pictures do not change while playing.
  const info = useQuery({ queryKey: ['thumbnails', fileId], queryFn: () => api.get<ThumbnailInfo>(`/api/media/${fileId}/thumbnails`), enabled: fileId !== undefined, staleTime: 10 * 60_000, retry: false });
  const tile = thumbnailTile(info.data, time);
  const scale = tile ? SHOWN_WIDTH / tile.width : 1;
  const half = tile ? SHOWN_WIDTH / 2 + 4 : 24;
  return (
    <div
      data-testid="seek-preview"
      className="pointer-events-none absolute bottom-full mb-2 flex -translate-x-1/2 flex-col items-center gap-1 sm:mb-3"
      style={{ left: Math.min(Math.max(x, half), Math.max(half, width - half)) }}
    >
      {tile && (
        <div
          data-testid="seek-preview-picture"
          className="overflow-hidden rounded-md border border-white/30 bg-black shadow-lg"
          style={{
            width: SHOWN_WIDTH,
            height: Math.round(tile.height * scale),
            backgroundImage: `url("${tile.url}")`,
            backgroundSize: `${px(tile.sheetWidth * scale)} ${px(tile.sheetHeight * scale)}`,
            backgroundPosition: `${px(-tile.x * scale)} ${px(-tile.y * scale)}`,
            backgroundRepeat: 'no-repeat',
          }}
        />
      )}
      <span className="rounded bg-black/80 px-1.5 py-0.5 text-xs tabular-nums sm:px-2 sm:text-sm">{formatClock(time)}</span>
    </div>
  );
}
