import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Feather } from '@expo/vector-icons';
import { errorMessage } from '../lib/connection';
import { dialog } from '../lib/dialog';
import { IMPROVE_ACTIONS, canStart, fitChoice, improveBody, jobOutcome, targetLanguages, type ImproveChoice, type ImproveInfo, type ImproveJob } from '../lib/improveSubtitles';
import type { SubtitleOption } from '../lib/playback';
import { useSession } from '../lib/session';
import { colors, radius } from '../lib/theme';
import { FocusPressable, styles } from './ui';

/**
 * Asking Bazarr for a better subtitle for a file (search again, sync, translate), and following the job:
 * once it is done the new or synced subtitle goes to `onResult`. Shared by the phone's menu and the TV's
 * "Improve" tab.
 */
export function useImproveSubtitles(fileId: number, enabled: boolean, wanted: string | null, onResult: (option: SubtitleOption) => void) {
  const { api, serverUrl, t } = useSession();
  const q = useQuery({
    queryKey: [serverUrl, 'improve-subtitles', fileId],
    queryFn: () => api.get<ImproveInfo>(`/api/media/${fileId}/subtitles/improve`),
    staleTime: 60_000,
    retry: false,
    enabled: enabled && fileId > 0,
    refetchInterval: (query) => (query.state.data?.job?.state === 'running' ? 3000 : false),
  });
  const [choice, setChoice] = useState<ImproveChoice>({ action: 'search', language: '', subtitle: '' });
  const fitted = q.data ? fitChoice(q.data, choice, wanted) : choice;

  const seen = useRef<number | null>(null);
  const result = useRef(onResult);
  result.current = onResult;
  useEffect(() => {
    // Only where it is in use (the phone's menu and the TV's tab share the answer).
    if (!enabled) return;
    const job = q.data?.job;
    if (job?.state === 'running') {
      seen.current = job.startedAt;
      return;
    }
    const outcome = jobOutcome(q.data, seen.current);
    if (outcome.kind === 'none') return;
    seen.current = null;
    if (outcome.kind === 'result') {
      result.current(outcome.option);
      dialog.alert('Vidalune', t(`bazarr.done.${outcome.action}`));
    } else if (outcome.kind === 'nothing') dialog.alert('Vidalune', t('bazarr.doneNothing'));
    else dialog.alert('Vidalune', t('bazarr.failed', { error: outcome.error }));
  }, [q.data, t, enabled]);

  const start = useMutation({
    mutationFn: () => api.post<{ job: ImproveJob }>(`/api/media/${fileId}/subtitles/improve`, improveBody(fitted)),
    onSuccess: () => void q.refetch(),
  });
  const ready = Boolean(q.data?.available) && !start.isPending && canStart(q.data!, fitted);
  return { q, choice: fitted, setChoice, start, ready };
}

/** "Improve subtitle" in the phone's player menu, when Bazarr is connected and knows the video. */
export function ImproveSubtitles({ fileId, wanted, onResult }: { fileId: number; wanted: string | null; onResult: (option: SubtitleOption) => void }) {
  const { t } = useSession();
  const [open, setOpen] = useState(false);
  const { q, choice, setChoice, start, ready } = useImproveSubtitles(fileId, true, wanted, onResult);
  const info = q.data;
  if (!info?.available) return null;
  const job = info.job;
  const running = job?.state === 'running';
  const subs = info.subtitles ?? [];
  const targets = targetLanguages(info, choice);
  const chip = (key: string, label: string, selected: boolean, onPress: () => void) => (
    <FocusPressable
      key={key}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{ paddingVertical: 6, paddingHorizontal: 10, borderRadius: radius.sm, backgroundColor: selected ? colors.button : colors.raised }}
    >
      <Text style={{ color: selected ? colors.buttonInk : colors.ink, fontSize: 13 }}>{label}</Text>
    </FocusPressable>
  );

  return (
    <View style={{ gap: 6 }}>
      <FocusPressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16, paddingVertical: 8, paddingHorizontal: 8, borderRadius: radius.sm }}
      >
        <Feather name="edit-3" size={16} color={colors.accent} />
        <Text style={[styles.label, { flex: 1, marginBottom: 0 }]}>{t('bazarr.improve')}</Text>
        {running ? <ActivityIndicator color={colors.accent} size="small" /> : <Feather name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.muted} />}
      </FocusPressable>
      {running && job && <Text style={{ color: colors.muted, paddingHorizontal: 8, fontSize: 13 }}>{t(`bazarr.running.${job.action}`)}</Text>}
      {open && (
        <View style={{ gap: 8, paddingHorizontal: 8 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {IMPROVE_ACTIONS.map((a) => chip(a, t(`bazarr.${a}`), choice.action === a, () => setChoice({ ...choice, action: a })))}
          </View>
          <Text style={{ color: colors.muted, fontSize: 12 }}>{t(`bazarr.${choice.action}Hint`)}</Text>
          {choice.action !== 'search' &&
            (subs.length === 0 ? (
              <Text style={{ color: colors.muted, fontSize: 13 }}>{t('bazarr.noSubtitles')}</Text>
            ) : (
              <>
                <Text style={{ color: colors.muted, fontSize: 12 }}>{t('bazarr.subtitle')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{subs.map((s) => chip(s.key, s.label, choice.subtitle === s.key, () => setChoice({ ...choice, subtitle: s.key })))}</View>
              </>
            ))}
          {choice.action !== 'sync' && (
            <>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{choice.action === 'translate' ? t('bazarr.to') : t('bazarr.language')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{targets.map((l) => chip(l.code, l.name, choice.language === l.code, () => setChoice({ ...choice, language: l.code })))}</View>
            </>
          )}
          <FocusPressable
            accessibilityRole="button"
            disabled={!ready}
            onPress={() => start.mutate()}
            style={{ alignItems: 'center', paddingVertical: 10, borderRadius: radius.sm, backgroundColor: colors.button, opacity: ready ? 1 : 0.5 }}
          >
            {start.isPending ? <ActivityIndicator color={colors.buttonInk} size="small" /> : <Text style={{ color: colors.buttonInk, fontWeight: '600' }}>{t('bazarr.start')}</Text>}
          </FocusPressable>
          {start.error ? <Text style={{ color: colors.danger }}>{errorMessage(start.error, t)}</Text> : null}
        </View>
      )}
    </View>
  );
}
