import { useState } from 'react';
import { Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useQuery } from '@tanstack/react-query';
import { formatClock } from '../lib/format';
import { useSession } from '../lib/session';
import { thumbnailTile, type ThumbnailInfo } from '../lib/thumbnails';

/** The preview pictures of a file's seek bar (made by the server ahead of time; none yet: not ready). */
export function useThumbnails(fileId: number | null | undefined): ThumbnailInfo | undefined {
  const { api, serverUrl } = useSession();
  const q = useQuery({
    queryKey: [serverUrl, 'thumbnails', fileId],
    // An older server has no such address: then there are simply no pictures.
    queryFn: () => api.get<ThumbnailInfo>(`/api/media/${fileId}/thumbnails`).catch((): ThumbnailInfo => ({ ready: false })),
    enabled: typeof fileId === 'number',
    staleTime: 10 * 60_000,
  });
  return q.data;
}

/**
 * Above a seek bar while seeking: the picture at `time` (when the server made them) and the time,
 * over the place on the bar (`fraction`, 0–1). Fills the bar's width; draws nothing itself.
 */
export function SeekPreview({ info, time, fraction, width: shownWidth, bottom, fontSize = 14 }: { info: ThumbnailInfo | undefined; time: number; fraction: number; width: number; bottom: number; fontSize?: number }) {
  const { api } = useSession();
  const [barWidth, setBarWidth] = useState(0);
  const tile = thumbnailTile(info, time);
  const scale = tile ? shownWidth / tile.width : 1;
  const boxWidth = tile ? shownWidth : 80;
  const left = Math.min(Math.max(0, fraction * barWidth - boxWidth / 2), Math.max(0, barWidth - boxWidth));
  return (
    <View pointerEvents="none" onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)} style={{ position: 'absolute', left: 0, right: 0, bottom, height: 0 }}>
      {barWidth > 0 && (
        <View style={{ position: 'absolute', left, bottom: 0, width: boxWidth, alignItems: 'center', gap: 6 }}>
          {tile && (
            <View style={{ width: shownWidth, height: Math.round(tile.height * scale), overflow: 'hidden', borderRadius: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', backgroundColor: '#000' }}>
              <Image
                source={{ uri: api.url(tile.url), headers: api.headers() }}
                cachePolicy="memory-disk"
                style={{ position: 'absolute', width: tile.sheetWidth * scale, height: tile.sheetHeight * scale, left: -tile.x * scale, top: -tile.y * scale }}
                accessibilityIgnoresInvertColors
              />
            </View>
          )}
          <Text style={{ color: '#fff', fontSize, fontWeight: '600', backgroundColor: 'rgba(0,0,0,0.75)', borderRadius: 6, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 2, fontVariant: ['tabular-nums'] }}>{formatClock(time)}</Text>
        </View>
      )}
    </View>
  );
}
