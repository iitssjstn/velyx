import { describe, expect, it } from 'vitest';
import { thumbnailTile, type ThumbnailIndex } from './thumbnails';

const info: ThumbnailIndex = { ready: true, interval: 10, width: 240, height: 136, columns: 10, rows: 10, count: 150, sheets: 2, urls: ['/a/0.jpg', '/a/1.jpg'] };

describe('preview picture for a time', () => {
  it('is the picture at or before the time, in its sheet', () => {
    expect(thumbnailTile(info, 0)).toEqual({ url: '/a/0.jpg', x: 0, y: 0, width: 240, height: 136, sheetWidth: 2400, sheetHeight: 1360 });
    expect(thumbnailTile(info, 139.9)).toMatchObject({ url: '/a/0.jpg', x: 720, y: 136 });
    expect(thumbnailTile(info, 1005)).toMatchObject({ url: '/a/1.jpg', x: 0, y: 0 });
  });

  it('stays on the last picture past the end, and the first before the start', () => {
    expect(thumbnailTile(info, 99_999)).toMatchObject({ url: '/a/1.jpg', x: 9 * 240, y: 4 * 136 });
    expect(thumbnailTile(info, -5)).toMatchObject({ x: 0, y: 0 });
  });

  it('is nothing without pictures', () => {
    expect(thumbnailTile({ ready: false }, 10)).toBeNull();
    expect(thumbnailTile(undefined, 10)).toBeNull();
    expect(thumbnailTile(info, Number.NaN)).toBeNull();
  });
});
