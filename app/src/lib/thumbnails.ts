/**
 * Preview pictures of the seek bar: the server packs one small picture every `interval` seconds
 * into sheets of `columns` × `rows` (GET /api/media/:id/thumbnails). The same file is on the website
 * (frontend/src/lib/thumbnails.ts).
 */
export interface ThumbnailIndex {
  ready: true;
  interval: number;
  width: number;
  height: number;
  columns: number;
  rows: number;
  count: number;
  sheets: number;
  /** One address per sheet. */
  urls: string[];
}

export type ThumbnailInfo = ThumbnailIndex | { ready: false };

/** Which part of which sheet shows the picture for a time (seconds in the file). */
export interface ThumbnailTile {
  url: string;
  /** Top-left corner of the picture in the sheet, and its size. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Size of the whole sheet (to scale it). */
  sheetWidth: number;
  sheetHeight: number;
}

export function thumbnailTile(info: ThumbnailInfo | null | undefined, time: number): ThumbnailTile | null {
  if (!info || !info.ready || !info.count || !info.interval || !Number.isFinite(time)) return null;
  // The picture at or just before the time.
  const n = Math.min(info.count - 1, Math.max(0, Math.floor(time / info.interval)));
  const perSheet = info.columns * info.rows;
  const sheet = Math.floor(n / perSheet);
  const url = info.urls?.[sheet];
  if (!url) return null;
  const inSheet = n % perSheet;
  return {
    url,
    x: (inSheet % info.columns) * info.width,
    y: Math.floor(inSheet / info.columns) * info.height,
    width: info.width,
    height: info.height,
    sheetWidth: info.columns * info.width,
    sheetHeight: info.rows * info.height,
  };
}
