import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { ActivityIndicator, Animated, BackHandler, Easing, LayoutAnimation, Modal, Pressable, ScrollView, Text, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEventListener } from 'expo';
import { VideoView, useVideoPlayer } from 'expo-video';
import { pauseMusic } from '../../../components/MusicPlayer';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Feather } from '@expo/vector-icons';
import { CastContext, MediaPlayerIdleReason, MediaPlayerState, useCastDevice, useMediaStatus, useRemoteMediaClient } from 'react-native-google-cast';
import { deviceDecoders } from '../../../../modules/vidalune-codecs';
import { Artwork } from '../../../components/media';
import { CastIcon } from '../../../components/CastIcon';
import { useCastStatus } from '../../../components/CastStatus';
import { ImproveSubtitles, useImproveSubtitles } from '../../../components/ImproveSubtitles';
import { OnlineSubtitles, useOnlineSubtitles } from '../../../components/OnlineSubtitles';
import { SeekBar } from '../../../components/SeekBar';
import { TV_MENU_WIDTH, TvPlayer } from '../../../components/TvPlayer';
import { MovieEndPanel, UpNextBackdrop, UpNextPanel, type MovieSuggestion } from '../../../components/UpNextPanel';
import { movieEndButtons, shrunkFrame, skipOffered, upNextButtons } from '../../../lib/upNext';
import { SeekPreview, useThumbnails } from '../../../components/SeekPreview';
import { CastReceiver, RemoteKeys, type CastCommand } from '../../../../modules/vidalune-tv';
import { TV, castRemoteOrientation, playbackOrientation, playerScreenState } from '../../../components/screen';
import { Button, styles } from '../../../components/ui';
import { castSettled, castStartAt, castStatus } from '../../../lib/castStatus';
import { applyCastTextTrackStyle, castLoadFailed, castLoadRequest, castTrackIds, followTv, loadCastWithCurrentSubtitle, sessionUsable, tvChanged, tvFilePosition, tvMedia, tvSubtitleKey, waitForCastReady, type CastSession, type TvSeen } from '../../../lib/cast';
import { episodeCode, formatClock, imagePath } from '../../../lib/format';
import { NO_ANSWER } from '../../../lib/api';
import { sendSpot } from '../../../lib/progress';
import { NO_RETRIES, NoEndpointError, captionLabel, RECONNECT_FOR_MS, RECONNECT_MS, endOfStream, fallbackCaps, withHls, withoutHls, withoutAudio, beyondPassthrough, passedThrough, copiesDolby, retryAt, playbackCaps, playerAudioPosition, preferredAudio, stillLoading, streamFrom, subtitleRequest, delayPath, savedDelay, type MediaEndpoint, type PlaybackAnswer, type PlaybackCaps, type SubtitleOption } from '../../../lib/playback';
import { defaultOnlineLanguage, languageCycle, languageName, nextLanguage, onlineLines } from '../../../lib/onlineSubtitles';
import { IMPROVE_ACTIONS, improveLines, nextOf, targetLanguages, withImproved } from '../../../lib/improveSubtitles';
import { startChoice } from '../../../lib/resume';
import { LONG_PAUSE_MS, savesOnLeave, watchedElsewhere } from '../../../lib/resumeGuard';
import { SPEEDS, nextSpeed, speedLabel } from '../../../lib/speed';
import { QUALITIES, nextQuality, qualityName, qualityText, type Quality } from '../../../lib/quality';
import { rememberAudio, rememberSubtitle, rememberedAudio, rememberedSubtitle, storeDevicePrefs, storeSeekStep, storeSubtitleStyle, storedDevicePrefs, storedSeekStep, storedSubtitleStyle } from '../../../lib/remember';
import { nextCountdown, type DevicePrefs } from '../../../lib/settings';
import { DEFAULT_SUBTITLE_STYLE, STYLE_LINES, syncPick, accountStyleField, TV_SUBTITLE_STYLE, castSubtitlePreview, editSubtitleStyle, clampPosition, nextStyleValue, stepDelay, SYNC_LINES, subtitleBottom, subtitleTextStyle, tvSubtitleBottom, TV_BAR_HEIGHT, type SubtitleStyle } from '../../../lib/subtitleStyle';
import { createSubtitleStyleSync, subtitlePreferencesReady, subtitleStyleAccountScope } from '../../../lib/subtitleStyleSync';
import { castConnectData, castGiven, castPlayerState, castSubtitleFor, castSubtitleKeys, castTrackIdsFor } from '../../../lib/castConnect';
import { choiceFor, initialSubtitle, type SubtitlePrefs } from '../../../lib/subtitles';
import { errorMessage } from '../../../lib/connection';
import { useSession } from '../../../lib/session';
import { addSeek, justSkipped, movieEndWindow, SEEK_COMBINE_MS, SEEK_STEPS, skipAt, upNextStart, type DoneSkip, type EpisodeSegments, type PendingSeek, type SeekStep, type SkipMode } from '../../../lib/skip';
import { colors, radius } from '../../../lib/theme';
import { tvFocus } from '../../../lib/tvFocus';
import { AUDIO_MODES, audioMenuPick, isAudioMode, type AudioMode } from '../../../lib/audioMode';
import { carryPosition, nextSwitch, showsPlainSpinner, switchLabel } from '../../../lib/streamSwitch';
import { idle } from '../../../lib/idleReset';
import { TV_CONTROLS_MS, initialTvState, pressKey, remoteKey, segmentMarks, tvButtons, tvTabs, type RemoteKey, type TvContext } from '../../../lib/tvRemote';
import { SUBTITLE_ERROR_FOR_MS, SUBTITLE_LOADING_AFTER_MS, cueTextAt, cuesFrom, type Cue } from '../../../lib/vtt';
import { dialog } from '../../../lib/dialog';
import { problemsFor, qualityLine, REPORT_KINDS, reportBody, reportLine, reportOutcome, reportPath, speedLine, type ReportKind, type ReportProblem } from '../../../lib/segmentReport';

interface NextEpisode {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  title: string | null;
  stillPath?: string | null;
  overview?: string | null;
  runtime?: number | null;
  durationSec?: number | null;
}

interface Item {
  kind: 'movie' | 'episode';
  id: number;
  fileId: number;
  title: string;
  subtitle: string | null;
  /** Artwork shown on the TV while casting. */
  artwork: string | null;
  poster: string | null;
  progress: { positionSec: number; durationSec: number; completed: boolean } | null;
  next: NextEpisode | null;
  segments: EpisodeSegments | null;
  /** The show's backdrop: behind the small picture at the end when the next episode has no still. */
  showBackdrop?: string | null;
  /** The episode's show: *Episodes* on the card at the end opens it. */
  showId?: number;
}

interface Prefs extends SubtitlePrefs {
  audioLanguage?: string | null;
  audioMode?: AudioMode;
  subtitleStyle?: SubtitleStyle | null;
  subtitleStyleTv?: SubtitleStyle | null;
  skipIntro?: SkipMode;
  skipCredits?: SkipMode;
  skipRecap?: SkipMode;
}

/** What the player needs of a film or episode (also fetched ahead for the next episode). */
async function loadPlayItem(api: ReturnType<typeof useSession>['api'], t: Translate, kind: string, id: string): Promise<Item> {
  if (kind === 'episode') {
    const e = await api.get<{ id: number; showTitle: string; seasonNumber: number; episodeNumber: number; title: string | null; stillPath?: string | null; showBackdropPath?: string | null; showPosterPath?: string | null; files: { id: number }[]; progress: Item['progress']; next: NextEpisode | null; segments?: EpisodeSegments | null; showId: number }>(`/api/episodes/${id}`);
    if (!e.files[0]) throw new Error(t('player.cannotPlay'));
    return { kind: 'episode', id: e.id, fileId: e.files[0].id, title: e.showTitle, subtitle: [episodeCode(e.seasonNumber, e.episodeNumber), e.title].filter(Boolean).join(' · '), artwork: e.stillPath ?? e.showBackdropPath ?? null, poster: e.showPosterPath ?? null, progress: e.progress, next: e.next, segments: e.segments ?? null, showBackdrop: e.showBackdropPath ?? null, showId: e.showId };
  }
  const m = await api.get<{ id: number; title: string; year: number | null; backdropPath?: string | null; posterPath?: string | null; files: { id: number }[]; progress: Item['progress']; segments?: EpisodeSegments | null }>(`/api/movies/${id}`);
  if (!m.files[0]) throw new Error(t('player.cannotPlay'));
  return { kind: 'movie', id: m.id, fileId: m.files[0].id, title: m.title, subtitle: m.year ? String(m.year) : null, artwork: m.backdropPath ?? m.posterPath ?? null, poster: m.posterPath ?? null, progress: m.progress, next: null, segments: m.segments ?? null };
}

const SAVE_EVERY_MS = 10_000;
const HIDE_CONTROLS_MS = 4000;
const NEXT_COUNTDOWN = 10;
/** How long the next episode's details, fetched during the countdown, are used without asking again. */
const PREFETCHED_FOR_MS = 60_000;
const DOUBLE_TAP_MS = 300;

export default function Player() {
  const { kind, id, t: startParam, tv: tvParam, bar, sub, audio, o, n, resume: resumeParam } = useLocalSearchParams<{ kind: string; id: string; t?: string; tv?: string; bar?: string; sub?: string; audio?: string; o?: string; n?: string; resume?: string }>();
  // Cast to this TV from a phone or browser (Cast Connect): their subtitle and audio track. Each cast
  // (n) starts the player again, also for the title that plays (the sender jumped or chose other audio).
  const given = castGiven({ sub, audio, o });
  const { api, t, serverUrl } = useSession();
  const [castActive, setCastActive] = useState(false);

  const item = useQuery({
    queryKey: [serverUrl, 'play-item', kind, id],
    // Fresh each time (gone when the player closes, so a reopen resumes from the latest point); only
    // the next episode, fetched ahead during the countdown, is used as it is for a minute.
    gcTime: 0,
    staleTime: PREFETCHED_FOR_MS,
    // Loaded once per playback, not again when coming back to the app.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: () => loadPlayItem(api, t, kind, id),
  });
  const prefs = useQuery({ queryKey: [serverUrl, 'account-prefs'], queryFn: () => api.get<Prefs>('/api/account/preferences') });
  const device = useQuery({ queryKey: ['device-prefs'], queryFn: storedDevicePrefs, staleTime: 0 });

  // Landscape without the navigation bar while watching (a swipe from the edge shows it briefly);
  // back to the app's own orientation when the last player closes.
  useEffect(() => {
    // Already casting: open as the TV's remote (upright), not as a video first.
    playerScreenState.enter(castStatus() === 'connected');
    return () => playerScreenState.leave();
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <Stack.Screen options={{ headerShown: false, animation: 'fade' }} />
      <StatusBar hidden={!castActive} />
      {item.error ? (
        <Problem message={errorMessage(item.error, t)} />
      ) : item.data && subtitlePreferencesReady(prefs) && device.data ? (
        <Playback key={`${item.data.kind}-${item.data.id}-${n ?? ''}`} item={item.data} prefs={prefs.data ?? null} device={device.data} startAt={startParam !== undefined ? Number(startParam) : null} resume={resumeParam === '1'} onTv={tvParam === '1'} fromBar={bar === '1'} given={given} onCastingChange={setCastActive} />
      ) : (
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} size="large" />
        </View>
      )}
    </View>
  );
}

function Problem({ message }: { message: string }) {
  const { t } = useSession();
  return (
    <View style={[styles.center, { backgroundColor: '#000', padding: 24, gap: 16 }]}>
      <Text style={[styles.body, { textAlign: 'center' }]}>{message}</Text>
      <Button label={t('player.back')} variant="ghost" onPress={() => router.back()} />
    </View>
  );
}

function Playback({ item, prefs, device, startAt, resume, onTv, fromBar, given, onCastingChange }: { item: Item; prefs: Prefs | null; /** Autoplay, the countdown and surround sound on this device. */ device: DevicePrefs; startAt: number | null; /** Opened to resume (Continue watching, a Resume button): no question first. */ resume: boolean; /** Opened because the TV started this title itself: it plays there already. */ onTv: boolean; /** Opened from the cast bar: the screen slides up from it (and down when closed). */ fromBar: boolean; /** The subtitle and audio a cast to this TV came with. */ given: ReturnType<typeof castGiven>; onCastingChange: (active: boolean) => void }) {
  const { api, t, serverUrl, language, cloudServerId, user } = useSession();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const player = useVideoPlayer(null, (p) => {
    p.timeUpdateEventInterval = 0.5;
    p.keepScreenOnWhilePlaying = true;
  });

  const [answer, setAnswer] = useState<PlaybackAnswer | null>(null);
  /** The stream's direct address: `null` when it has none, `undefined` while it is still being found. */
  const [mediaEndpoint, setMediaEndpoint] = useState<MediaEndpoint | null | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [scrub, setScrub] = useState<number | null>(null);
  /** Preview pictures of the seek bar (shown while dragging it, or stepping with the remote). */
  const thumbnails = useThumbnails(item.fileId);
  const [controls, setControls] = useState(true);
  const [menu, setMenu] = useState(false);
  const [audioIndex, setAudioIndex] = useState<number | null>(null);
  /** Voices boosted or night mode: stored with the account, the server converts the audio for it. */
  const [audioMode, setAudioMode] = useState<AudioMode>(isAudioMode(prefs?.audioMode) ? prefs.audioMode : 'normal');
  const [subtitle, setSubtitle] = useState<SubtitleOption | null>(null);
  /** Subtitles fetched online during this playback (the server lists them too from the next time). */
  const [fetchedSubs, setFetchedSubs] = useState<SubtitleOption[]>([]);
  // A subtitle Bazarr synced takes the place of the server's (a new address, so it is read again).
  const subtitleOptions = [...(answer?.subtitles ?? []).map((s) => fetchedSubs.find((f) => f.key === s.key) ?? s), ...fetchedSubs.filter((f) => !answer?.subtitles.some((s) => s.key === f.key))];
  const [cues, setCues] = useState<Cue[]>([]);
  /** How subtitles look (kept on this device and the account; the TV app has its own) and their timing for this playback (+ is later). */
  const [subStyle, setSubStyle] = useState<SubtitleStyle>(DEFAULT_SUBTITLE_STYLE);
  const styleRef = useRef(subStyle);
  styleRef.current = subStyle;
  const [castStyleFallback, setCastStyleFallback] = useState(false);
  const [subDelay, setSubDelay] = useState(0);
  /** Playback speed (as on the website); for this playback only. */
  const [speed, setSpeed] = useState(1);
  /** Playback quality, kept on this device (Automatic: the server decides, the original at home). */
  const [quality, setQuality] = useState<Quality>(device.quality);
  /** Opened without saying where to start, with a point to resume from: resume or start over (null: not asked). */
  const [resumeAsk, setResumeAsk] = useState<number | null>(null);
  const [screenHeight, setScreenHeight] = useState(360);
  const [styleSaveFailed, setStyleSaveFailed] = useState(false);
  const styleAlive = useRef(true);
  const styleConnection = useRef({ api, serverUrl, cloudServerId, userId: user?.id ?? null });
  styleConnection.current = { api, serverUrl, cloudServerId, userId: user?.id ?? null };
  const styleSync = useRef<ReturnType<typeof createSubtitleStyleSync> | null>(null);
  const styleField = accountStyleField(TV);
  if (!styleSync.current) {
    const scope = subtitleStyleAccountScope(styleConnection.current);
    styleSync.current = createSubtitleStyleSync({
      scope,
      readDevice: storedSubtitleStyle,
      writeDevice: storeSubtitleStyle,
      writeAccount: (style) => styleConnection.current.api.put('/api/account/preferences', { [styleField]: style }),
      change: (style) => {
        styleRef.current = style;
        setSubStyle(style);
        setStyleSaveFailed(false);
      },
      saved: (style) => {
        setStyleSaveFailed(false);
        qc.setQueryData<Prefs>([styleConnection.current.serverUrl, 'account-prefs'], (current) => current ? { ...current, [styleField]: style } : current);
      },
      failed: () => setStyleSaveFailed(true),
      active: () => styleAlive.current && subtitleStyleAccountScope(styleConnection.current) === scope,
    });
  }
  useEffect(() => {
    styleAlive.current = true;
    void styleSync.current!.load(prefs?.[styleField] ?? null).catch(() => undefined);
    return () => {
      styleAlive.current = false;
    };
    // Account/device priority is decided once; edits win over delayed reads during playback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // "Intro or credits not right?": which part, then what is wrong; sent with where the viewer is now.
  const episode = item.kind === 'episode';
  const sendReport = async (kind: ReportKind, problem: ReportProblem, at: number) => {
    let err: unknown = null;
    try {
      await api.post(reportPath(item.id), reportBody(kind, problem, at));
    } catch (e) {
      err = e;
    }
    const outcome = reportOutcome(err);
    dialog.alert(outcome === 'sent' ? t('report.thanks') : t('report.title'), outcome === 'sent' ? t('report.thanksText') : outcome === 'tooMany' ? t('report.tooMany') : t('report.failed'));
  };
  const reportProblem = () => {
    const at = position;
    const cancel = { text: t('common.cancel'), style: 'cancel' as const };
    dialog.alert(t('report.title'), t('report.which'), [
      cancel,
      ...REPORT_KINDS.map((kind) => ({
        text: t(`report.kind.${kind}`),
        onPress: () =>
          dialog.alert(t(`report.kind.${kind}`), t('report.what'), [
            cancel,
            ...problemsFor(Boolean(item.segments?.[kind])).map((problem) => ({ text: t(`report.problem.${problem}`), onPress: () => void sendReport(kind, problem, at) })),
          ]),
      })),
    ]);
  };
  const changeStyle = (patch: Partial<SubtitleStyle>) => {
    const next = editSubtitleStyle(styleRef.current, patch);
    void styleSync.current!.save(next).catch(() => {
      if (styleAlive.current) setStyleSaveFailed(true);
    });
  };
  const [ended, setEnded] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [nextDismissed, setNextDismissed] = useState(false);
  /** Watch credits on the card at the end of a movie: the picture full size until the end. */
  const [movieEndDismissed, setMovieEndDismissed] = useState(false);
  /** Quick taps back/forward add up ("+30"); the step is kept on this device. */
  const [seekFlash, setSeekFlash] = useState<{ side: 'back' | 'forward'; total: number; at: number } | null>(null);
  const [seekStep, setSeekStep] = useState<SeekStep>(10);
  const seekRun = useRef<PendingSeek | null>(null);
  useEffect(() => {
    let alive = true;
    void storedSeekStep().then((s) => alive && setSeekStep(s));
    return () => {
      alive = false;
    };
  }, []);
  const pendingSeek = useRef<number | null>(null);
  const tracksSet = useRef(false);
  /** A stream is loaded and ready (the player exists before that, without a video). */
  const streamReady = useRef(false);
  const lastSave = useRef(0);
  /** The spot saved last by this player (null: none yet). */
  const savedPos = useRef<number | null>(null);
  /** When playback paused (null: playing or not started); after a long pause the spot saved elsewhere is looked up. */
  const pausedAt = useRef<number | null>(null);
  /** Looking up the spot saved elsewhere: nothing is saved meanwhile. */
  const checkingElsewhere = useRef(false);
  const seekToRef = useRef<(target: number) => void>(() => undefined);
  /** The video really played here (or on the TV): before that, the position is not known and is never saved. */
  const begun = useRef(false);
  /** Counts loads: a seek that started later wins, whichever stream answer comes back first. */
  const loads = useRef(0);
  /** What the device and the TV or soundbar behind it play, asked once per title (a soundbar can be switched on or off). */
  const [decoders] = useState(deviceDecoders);
  /** The caps of the current stream; after a failed first try, the safer second-try caps. */
  const capsRef = useRef<PlaybackCaps>({ ...playbackCaps(decoders), ...(device.surround ? { audioChannels: 'surround' as const } : {}), quality: device.quality });
  /** Another quality was chosen: the server picks the stored copy (or none) again instead of keeping the current one. */
  const newQuality = useRef(false);
  /** The countdown to the next episode, or null when it does not start by itself (Account → Playback). */
  const autoNext = nextCountdown(device);
  const triedFallback = useRef(false);
  const triedConverted = useRef(false);
  const autoSkipped = useRef(new Set<string>());
  /** The last skip, so its button does not come back while the stream lands just before where it went. */
  const doneSkip = useRef<DoneSkip | null>(null);

  const duration = answer?.file.durationSec ?? answer?.decision.durationSec ?? 0;
  const position = offset + time;

  /** Loads the stream (again) for `at` seconds into the file. */
  /** The direct address that answered for this playback (by its token), reused when a seek restarts the stream. */
  const reachedRef = useRef<{ token: string; base: string } | null>(null);
  /** The pieces (HLS) failed to play on this device: the live stream from then on. */
  const noHls = useRef(false);
  /** Where a seek that restarts the stream goes: shown at once, until the new stream is there. */
  const [seekingTo, setSeekingTo] = useState<number | null>(null);
  /** The note while the player changes to a new stream (voices, audio track, a seek that restarts it). */
  const [switching, switchEvent] = useReducer(nextSwitch, null);
  /**
   * Where the viewer was when the stream started changing (another quality, voices or audio track), until
   * the new stream plays. Meanwhile the player does not know (the new stream says 0 until it has gone
   * there), so a second change or a save in between uses this spot instead of losing the place.
   */
  const heldAt = useRef<number | null>(null);
  useEffect(() => {
    if (!switching) heldAt.current = null;
  }, [switching]);
  const load = useCallback(
    async (a: PlaybackAnswer, at: number, autoplay = true) => {
      // Playing on a Chromecast: the phone stays quiet.
      if (castingRef.current) return;
      const loadId = ++loads.current;
      setLoading(true);
      switchEvent({ type: 'loading' });
      const reached = reachedRef.current?.token === a.directPlayback?.token ? reachedRef.current?.base : undefined;
      const s = await streamFrom(api, a, at, fetch, reached).catch((err) => {
        if (loadId === loads.current) setSeekingTo(null);
        throw err;
      });
      if (loadId !== loads.current) return;
      reachedRef.current = s.mediaBase && s.mediaToken ? { token: s.mediaToken, base: s.mediaBase } : null;
      setMediaEndpoint(s.mediaBase && s.mediaToken ? { baseUrl: s.mediaBase, token: s.mediaToken } : null);
      setOffset(s.offset);
      setTime(Math.max(0, at - s.offset));
      // Direct play starts at 0 and seeks once the file is open; a remux stream already starts there.
      pendingSeek.current = a.decision.seek === 'range' && at > 0 ? at : null;
      tracksSet.current = false;
      streamReady.current = false;
      setEnded(false);
      await player.replaceAsync({ uri: s.uri, ...(a.decision.hls ? { contentType: 'hls' as const } : {}), headers: s.mediaToken ? {} : api.headers(), metadata: { title: item.title, artist: item.subtitle ?? undefined } });
      if (loadId !== loads.current) return;
      setSeekingTo(null);
      if (autoplay && !castingRef.current) player.play();
      else setLoading(false);
    },
    [api, player, item.title, item.subtitle],
  );

  // ---------------------------------------------------------------- casting
  // A Chromecast picked with the cast button: the video continues there (the Chromecast fetches
  // it itself with a short-lived token for this file) and this player becomes its remote control.
  const client = useRemoteMediaClient();
  const clientRef = useRef(client);
  clientRef.current = client;
  const mounted = useRef(true);
  const castLoadId = useRef(0);
  const castLoading = useRef(false);
  const styleQueue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; castLoadId.current++; };
  }, []);
  const castDevice = useCastDevice();
  const mediaStatus = useMediaStatus();
  // The file Vidalune's TV player says it plays (null: unknown, or another receiver).
  const tvFile = useRef<number | null>(null);
  tvFile.current = tvMedia(mediaStatus?.mediaInfo)?.fileId ?? null;
  // A subtitle chosen here, until the TV reports it.
  const subtitleSent = useRef<{ key: string | null; until: number } | null>(null);
  // The TV's position (file time) while casting, as last reported; saved when casting ends.
  const tvPosition = useRef<number | null>(null);
  const onTvProgress = useRef<(streamSec: number) => void>(() => undefined);
  // Where the TV was last asked to start (in the file), and whether it got there.
  const tvStartedAt = useRef(0);
  const tvSettled = useRef(false);
  // The TV reports its position through the Cast SDK's own progress listener. It runs natively, so it
  // keeps coming while the app is in the background (phone locked, another app open), when JavaScript
  // timers and effects wait; the position is therefore saved straight from it (see below).
  useEffect(() => {
    if (!client) return;
    void client
      .getStreamPosition()
      .then((p) => p !== null && onTvProgress.current(p))
      .catch(() => undefined);
    const subscription = client.onMediaProgressUpdated((p) => onTvProgress.current(p), 0.5);
    return () => subscription.remove();
  }, [client]);
  const [casting, setCasting] = useState(false);
  const castingRef = useRef(false);
  // A Chromecast already connected when the title opens: the remote shows at once, and nothing
  // plays on the phone while the TV is being given the title.
  const castNow = useCastStatus();
  const remote = casting || castNow === 'connected';
  useEffect(() => { onCastingChange(remote); }, [remote, onCastingChange]);
  useEffect(() => {
    if (remote) castRemoteOrientation();
    else playbackOrientation();
  }, [remote]);
  // Where this playback is meant to start (the resume point), for a TV that takes over before the phone played.
  const wantedStart = useRef<number | null>(null);
  // The phone did not load the video because a Chromecast was connected.
  const localSkipped = useRef(false);
  const castSession = useRef<{ session: CastSession; audio: number | null } | null>(null);
  const [castPreparing, setCastPreparing] = useState(false);
  const subtitleRef = useRef<SubtitleOption | null>(null);
  subtitleRef.current = subtitle;

  const castFailed = useCallback(
    (err: unknown, stop = true) => {
      if (!mounted.current) return;
      dialog.alert(t('player.castFailed'), castLoadFailed(err) ? t('player.castTvFailed') : errorMessage(err, t));
      if (stop) void CastContext.getSessionManager().endCurrentSession(true).catch(() => undefined);
    },
    [t],
  );
  const applyCastStyle = useCallback(() => {
    const target = client;
    const active = () => mounted.current && target !== null && target === clientRef.current && castingRef.current && !castLoading.current;
    const pending = styleQueue.current.catch(() => undefined).then(async () => {
      if (!target || !active()) return;
      const fallback = await applyCastTextTrackStyle({
        style: () => styleRef.current,
        apply: (style) => target.setTextTrackStyle(style),
        active,
        fallback: (error) => castFailed(new Error(`${t('subtitleStyle.castFallback')}\n${errorMessage(error, t)}`), false),
      });
      if (active() && fallback !== null) setCastStyleFallback(fallback);
    });
    styleQueue.current = pending;
    return pending;
  }, [client, castFailed, t]);

  /** Loads the file on the Chromecast from `at` seconds (for an audio track). */
  const castLoad = useCallback(
    async (at: number, audio: number | null) => {
      if (!client) return;
      const loadId = ++castLoadId.current;
      const active = () => mounted.current && clientRef.current === client && castLoadId.current === loadId && castingRef.current;
      castLoading.current = true;
      try {
        setLoading(true);
        let s = castSession.current;
        if (!s || !sessionUsable(s.session, audio, s.audio)) {
          const session = await api.post<CastSession>('/api/cast/session', { fileId: item.fileId, ...(audio !== null ? { audioIndex: audio } : {}), ...(answer?.file.id === item.fileId && answer.decision.optimized ? { optimizationId: answer.decision.optimized.id } : {}) });
          if (!active()) return;
          s = castSession.current = { session, audio };
        }
        if (s.session.preparing) {
          // A large file is read once before the TV can have it; without waiting the TV gives up (2100).
          setCastPreparing(true);
          try {
            const optimized = s.session.decision.optimized ? `&optimizationId=${s.session.decision.optimized.id}` : '';
            if (!(await waitForCastReady({ ask: () => api.get(`/api/cast/ready?fileId=${item.fileId}${optimized}`), active, unreadable: t('player.castUnreadable') }))) return;
            s.session.preparing = false;
          } finally {
            if (mounted.current) setCastPreparing(false);
          }
        }
        if (!s.session.serverUrl) throw new Error(t('player.noDirectEndpoint'));
        // A repackaged stream starts at the keyframe before `at`.
        const keyframe = s.session.decision.seek === 'restart' && at > 0 ? await api.get<{ start: number; seek: number }>(`/api/media/${item.fileId}/keyframe?t=${at.toFixed(3)}${s.session.decision.optimized ? `&optimized=${s.session.decision.optimized.id}` : ''}`).then((r) => ({ offset: r.start, seek: r.seek })) : null;
        if (!active()) return;
        // Load the safe TV preset first; unsupported custom styling must not prevent playback.
        const { request, offset: from } = castLoadRequest({ session: s.session, url: (path) => new URL(path, `${s!.session.serverUrl}/`).toString(), title: item.title, subtitle: item.subtitle, artwork: imagePath(item.poster ?? item.artwork, 'w780'), at, keyframe, subtitleKey: subtitleRef.current?.key ?? null, fileId: item.fileId, audioIndex: audio, item: { kind: item.kind, id: item.id } });
        setOffset(from);
        setTime(Math.max(0, at - from));
        tvStartedAt.current = at;
        tvSettled.current = false;
        setEnded(false);
        subtitleSent.current = { key: subtitleRef.current?.key ?? null, until: Date.now() + 5000 };
        await loadCastWithCurrentSubtitle({ request, session: s.session, subtitleKey: () => subtitleRef.current?.key ?? null, load: (media) => client.loadMedia(media), select: (ids) => client.setActiveTrackIds(ids), active });
        if (active()) {
          castLoading.current = false;
          await applyCastStyle().catch((error) => castFailed(error, false));
        }
      } catch (error) {
        if (active()) throw error;
      } finally {
        if (castLoadId.current === loadId) castLoading.current = false;
      }
    },
    [api, client, item.fileId, item.title, item.subtitle, item.artwork, item.poster, answer, t, applyCastStyle, castFailed],
  );
  const attachTv = useRef(onTv);
  /** The TV plays this title already (it started it itself): this screen becomes its remote without loading it again. */
  const castAttach = useCallback(
    async (audio: number | null) => {
      if (!client) return;
      setOffset(0);
      tvStartedAt.current = 0;
      tvSettled.current = true;
      setEnded(false);
      // For its subtitles (the TV numbers them in the same order) and later changes.
      const session = await api.post<CastSession>('/api/cast/session', { fileId: item.fileId });
      if (mounted.current) castSession.current = { session, audio };
    },
    [api, client, item.fileId],
  );
  useEffect(() => {
    setCastStyleFallback(false);
    if (casting && client && !castLoading.current) void applyCastStyle().catch((error) => castFailed(error, false));
  }, [subStyle, casting, client, applyCastStyle, castFailed]);

  /** Asks the server how to play the file on this device (for an audio track), then plays from `at`. */
  /** Waiting for the connection to come back (the internet fell away, the server restarts). */
  const [reconnecting, setReconnecting] = useState(false);
  /** Between a break and the stream playing again. */
  const retrying = useRef(false);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
  }, []);
  /** Since when no address of the server answered, while still looking (null: not looking). */
  const searching = useRef<number | null>(null);
  const decideRef = useRef<(at: number, wantedAudio?: number) => Promise<void>>(async () => undefined);
  /** The words for a problem: none of the server's addresses answers, or what the error says. */
  const problemText = (err: unknown) => (err instanceof NoEndpointError ? t('player.noEndpoint') : errorMessage(err, t));
  const decide = useCallback(
    async (at: number, wantedAudio?: number) => {
      try {
        if (castingRef.current && wantedAudio !== undefined) {
          setAudioIndex(wantedAudio);
          await castLoad(at, wantedAudio);
          return;
        }
        const keepCopy = !newQuality.current;
        newQuality.current = false;
        const caps = { ...capsRef.current, ...(wantedAudio !== undefined ? { audioIndex: wantedAudio } : {}), ...(keepCopy && answer?.file.id === item.fileId && answer.decision.optimized ? { optimizationId: answer.decision.optimized.id } : {}) };
        let a = await api.post<PlaybackAnswer>(`/api/media/${item.fileId}/playback`, caps);
        if (wantedAudio === undefined && a.analysis.mode !== 'unsupported') {
          // The audio language chosen last (on this device, else the account's), when this file has it.
          const language = (await rememberedAudio()) ?? prefs?.audioLanguage ?? null;
          const audio = preferredAudio(a.file.audioTracks, language, a.decision.audioIndex);
          if (audio !== undefined) a = await api.post<PlaybackAnswer>(`/api/media/${item.fileId}/playback`, { ...caps, audioIndex: audio });
        }
        // More channels than the TV or soundbar takes: converted after all, instead of no sound.
        const beyond = beyondPassthrough(a, decoders);
        if (beyond) {
          capsRef.current = withoutAudio(capsRef.current, [beyond]);
          a = await api.post<PlaybackAnswer>(`/api/media/${item.fileId}/playback`, { ...withoutAudio(caps, [beyond]), ...(a.decision.audioIndex !== null ? { audioIndex: a.decision.audioIndex } : {}) });
        }
        if (a.analysis.mode === 'unsupported') {
          setProblem([t('player.cannotPlay'), ...a.analysis.problems].join('\n\n'));
          return;
        }
        // In pieces when the server offers them (seeking without a new stream), unless they did not play here.
        if (!noHls.current) a = withHls(a);
        const sameStream = answer && a.decision.streamUrl === answer.decision.streamUrl && a.decision.seek === 'range';
        setAnswer(a);
        setAudioIndex(a.decision.audioIndex);
        if (sameStream) {
          // Same file, other audio track: the player switches without reloading.
          const pos = playerAudioPosition(a.file.audioTracks, a.decision.audioIndex);
          const track = pos >= 0 ? player.availableAudioTracks[pos] : undefined;
          if (track) player.audioTrack = track;
          switchEvent({ type: 'done' });
          return;
        }
        wantedStart.current = at;
        // Casting already: the TV gets it (below), the phone does not play it too.
        if (!castingRef.current && castStatus() === 'connected') {
          localSkipped.current = true;
          switchEvent({ type: 'done' });
          return;
        }
        // What plays now is replaced: it stops here instead of playing on under the note.
        player.pause();
        await load(a, at);
        searching.current = null;
        setReconnecting(false);
      } catch (err) {
        // No address of the server answers (its connection or address is gone for a moment), or the
        // server is away (an update, a restart): keep looking every few seconds, for ten minutes,
        // instead of showing an error straight away.
        if (err instanceof NoEndpointError || (err as { status?: number } | null)?.status === NO_ANSWER) {
          const since = searching.current ?? Date.now();
          searching.current = since;
          if (Date.now() - since < RECONNECT_FOR_MS) {
            setReconnecting(true);
            if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
            reconnectTimer.current = setTimeout(() => {
              reconnectTimer.current = null;
              void decideRef.current(at, wantedAudio);
            }, RECONNECT_MS);
            return;
          }
          searching.current = null;
        }
        setReconnecting(false);
        switchEvent({ type: 'failed' });
        setProblem(problemText(err));
      }
    },
    [api, item.fileId, answer, load, castLoad, player, t, prefs?.audioLanguage, decoders],
  );
  decideRef.current = decide;

  // Start: resume where the viewer stopped (unless asked to start elsewhere).
  useEffect(() => {
    const choice = startChoice({ startAt, resume, following: onTv, progress: item.progress });
    if (choice.ask) {
      setResumeAsk(choice.at);
      setLoading(false);
      return;
    }
    void decide(choice.at, given.audioIndex);
    // Once per item.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** The answer to the question at the start: from where the viewer stopped, or from the beginning. */
  const answerResume = (fromStart: boolean) => {
    if (resumeAsk === null) return;
    const at = fromStart ? 0 : resumeAsk;
    setResumeAsk(null);
    setLoading(true);
    void decide(at, given.audioIndex);
  };

  // Playback speed: set again on every new stream (a seek or another audio track loads one).
  useEffect(() => {
    if (!casting) player.playbackRate = speed;
  }, [player, speed, answer, offset, casting]);

  // The sync correction: a fetched subtitle starts at the one saved for it (for everyone who watches the
  // file with it), as on the website; another subtitle at none. A change to a fetched one is saved
  // 0.8 s after the last step, and when the player closes.
  const delays = useRef(new Map<string, number>());
  const delaySave = useRef<{ path: string; delay: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const flushDelay = useCallback(() => {
    const pending = delaySave.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    delaySave.current = null;
    void api.put(pending.path, { delay: pending.delay }).catch(() => undefined);
  }, [api]);
  useEffect(() => {
    setSubDelay(subtitle ? (delays.current.get(subtitle.key) ?? savedDelay(subtitle)) : 0);
  }, [subtitle]);
  useEffect(() => flushDelay, [flushDelay]);
  const changeDelay = (next: number) => {
    setSubDelay(next);
    if (!subtitle) return;
    delays.current.set(subtitle.key, next);
    const path = delayPath(subtitle);
    if (!path) return;
    if (delaySave.current && delaySave.current.path !== path) flushDelay();
    if (delaySave.current) clearTimeout(delaySave.current.timer);
    delaySave.current = { path, delay: next, timer: setTimeout(flushDelay, 800) };
  };

  // The subtitle the account asks for (or the last choice on this device), once the list is known.
  const subtitlePicked = useRef(false);
  useEffect(() => {
    if (!answer || subtitlePicked.current) return;
    subtitlePicked.current = true;
    // The one a phone or browser showed when it cast this title to the TV.
    if (given.subtitleKey !== undefined) {
      const sent = given.subtitleKey === null ? null : answer.subtitles.find((o) => o.key === given.subtitleKey);
      if (sent !== undefined) return setSubtitle(sent);
    }
    const audio = answer.file.audioTracks.find((a) => a.index === answer.decision.audioIndex);
    void rememberedSubtitle().then((remembered) => setSubtitle((current) => current ?? initialSubtitle(answer.subtitles, prefs, remembered, audio?.language ?? null)));
  }, [answer, prefs]);
  /** A subtitle picked in the menu: shown now and remembered for the next time. */
  const chooseSubtitle = (option: SubtitleOption | null) => {
    setSubtitle(option);
    setMenu(false);
    void rememberSubtitle(choiceFor(option));
  };

  // Subtitles are shown by the app (the same for direct play and remux), from the server's WebVTT.
  // A subtitle inside the file is read by the server first (minutes on a NAS): "Loading subtitle…"
  // once it takes a moment, and a message when it could not be loaded, instead of nothing at all.
  const [subLoad, setSubLoad] = useState<'loading' | 'error' | null>(null);
  useEffect(() => {
    setCues([]);
    setSubLoad(null);
    if (!subtitle) return;
    let alive = true;
    const slow = setTimeout(() => alive && setSubLoad('loading'), SUBTITLE_LOADING_AFTER_MS);
    let gone: ReturnType<typeof setTimeout> | undefined;
    // Only once the stream's address is known (this effect runs again then); until then "loading" if it takes a moment.
    const request = subtitleRequest(api, subtitle, mediaEndpoint);
    if (!request) return () => {
      alive = false;
      clearTimeout(slow);
    };
    fetch(request.url, { headers: request.headers })
      .then(cuesFrom)
      .then((list) => {
        if (!alive) return;
        setCues(list);
        setSubLoad(null);
      })
      .catch(() => {
        if (!alive) return;
        setSubLoad('error');
        gone = setTimeout(() => alive && setSubLoad(null), SUBTITLE_ERROR_FOR_MS);
      })
      .finally(() => clearTimeout(slow));
    return () => {
      alive = false;
      clearTimeout(slow);
      clearTimeout(gone);
    };
  }, [subtitle, api, mediaEndpoint]);

  // The subtitle line now, read from the player several times a second: its time events come every 0.5 s,
  // which shows a line up to half a second late. Only a new line draws the screen again.
  const [cueText, setCueText] = useState('');
  useEffect(() => {
    setCueText('');
    if (casting || !cues.length) return;
    const tick = () => {
      const now = cueTextAt(cues, offset + player.currentTime - subDelay);
      setCueText((old) => (old === now ? old : now));
    };
    tick();
    const timer = setInterval(tick, 120);
    return () => clearInterval(timer);
  }, [player, cues, offset, subDelay, casting]);

  const lastTime = useRef(0);
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    if (castingRef.current) return;
    // Playing on: the spinner goes, also when the player's status did not say so (some devices).
    setLoading((l) => stillLoading(l, lastTime.current, currentTime, player.playing));
    if (player.playing && currentTime > lastTime.current + 0.05) {
      retrying.current = false;
      setReconnecting(false);
    }
    lastTime.current = currentTime;
    setTime(currentTime);
  });
  useEventListener(player, 'playingChange', ({ isPlaying }) => {
    if (castingRef.current) return;
    setPlaying(isPlaying);
    // A film or episode and music never play at once.
    if (isPlaying) pauseMusic();
  });
  // On a TV, playing keeps the app from going back to Home after a while (lib/idleReset.ts).
  useEffect(() => {
    if (TV) idle.setPlaying(playing);
  }, [playing]);
  useEffect(() => () => {
    if (TV) idle.setPlaying(false);
  }, []);
  useEventListener(player, 'statusChange', ({ status, error }) => {
    if (castingRef.current) return;
    setLoading(status === 'loading');
    if (status === 'loading') switchEvent({ type: 'loading' });
    if (status === 'readyToPlay') {
      streamReady.current = true;
      switchEvent({ type: 'ready' });
    }
    if (status === 'readyToPlay' && pendingSeek.current !== null) {
      player.currentTime = pendingSeek.current;
      pendingSeek.current = null;
    }
    // Once per stream: setting tracks again after every buffering pause can interrupt playback.
    if (status === 'readyToPlay' && answer && !tracksSet.current) {
      tracksSet.current = true;
      // No subtitles from the file itself: the app shows its own.
      player.subtitleTrack = null;
      const pos = playerAudioPosition(answer.file.audioTracks, answer.decision.audioIndex);
      const track = pos >= 0 ? player.availableAudioTracks[pos] : undefined;
      // The pieces carry only the chosen audio track; a file has them all.
      if (track && answer.decision.seek === 'range' && !answer.decision.hls) player.audioTrack = track;
    }
    if (status === 'error') {
      // It played, then failed (a lost connection; a converted stream the server ended while the
      // app was in the background): continue from the same spot.
      // Also a stream opened again while the connection is still gone: keep waiting.
      if ((streamReady.current || retrying.current) && continueAt(position)) return;
      // The original Dolby track did not play: once, the same stream with the audio converted.
      if (answer && copiesDolby(answer) && !triedConverted.current) {
        triedConverted.current = true;
        capsRef.current = withoutAudio(capsRef.current, ['ac3', 'eac3']);
        void decide(position, audioIndex ?? undefined);
        return;
      }
      // The pieces did not play on this device: the live stream from the same spot, for the rest of this title.
      if (answer?.decision.hls && !noHls.current) {
        noHls.current = true;
        const live = withoutHls(answer);
        setAnswer(live);
        void load(live, position).catch((err: unknown) => setProblem(errorMessage(err, t)));
        return;
      }
      // The original file did not play after all: once, ask the server for a repackaged stream.
      if (answer?.decision.engine === 'direct' && !triedFallback.current) {
        triedFallback.current = true;
        capsRef.current = fallbackCaps(capsRef.current);
        void decide(position, audioIndex ?? undefined);
        return;
      }
      setProblem(t('player.failed', { reason: error?.message ?? t('common.error') }));
    }
  });
  // A stream that stops well before the end broke off (connection lost, server stalled): continue
  // from there — a few times at most at the same spot — instead of ending the episode.
  const resumes = useRef(NO_RETRIES);
  /** Continues the stream at `at` when it broke off; false when it keeps breaking there. */
  const continueAt = (at: number): boolean => {
    if (!answer) return false;
    const next = retryAt(resumes.current, at);
    resumes.current = next.retries;
    if (!next.allowed) {
      retrying.current = false;
      setReconnecting(false);
      return false;
    }
    retrying.current = true;
    const attempt = () => {
      reconnectTimer.current = null;
      // A stream that cannot be opened yet (no connection): wait and try again, the same way.
      void load(answer, at).catch((err: unknown) => {
        if (!continueAt(at)) setProblem(problemText(err));
      });
    };
    if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
    if (next.delayMs > 0) {
      setReconnecting(true);
      reconnectTimer.current = setTimeout(attempt, next.delayMs);
    } else attempt();
    return true;
  };
  useEventListener(player, 'playToEnd', () => {
    if (castingRef.current) return;
    const kind = answer ? endOfStream(streamReady.current, position, duration) : 'ignore';
    if (kind === 'ignore') return;
    if (kind === 'resume') {
      if (continueAt(position)) return;
      void save(position, true);
      setProblem(t('player.interrupted'));
      return;
    }
    finished();
  });
  /** Played to the end (on the phone or the TV). */
  const finished = () => {
    void save(duration, true);
    setEnded(true);
    setControls(true);
    // While casting, Vidalune's TV player counts down and starts the next episode itself.
    if (item.next && autoNext !== null && !nextDismissed && countdown === null && !castingRef.current) setCountdown(autoNext);
    // A movie played to the end (here, not on a TV): back to its page, as on the website.
    if (item.kind === 'movie' && !castingRef.current) router.back();
  };

  // Connected to a Chromecast: continue there from here (also when the next episode opens while
  // casting). Disconnected: back on the phone where the TV was, paused.
  useEffect(() => {
    if (client && answer && !castingRef.current) {
      castingRef.current = true;
      setCasting(true);
      player.pause();
      localSkipped.current = false;
      // Opened because the TV started this title itself: once, when the TV is (still) on it.
      const attach = attachTv.current && (tvFile.current === null || tvFile.current === item.fileId);
      attachTv.current = false;
      if (attach) void castAttach(audioIndex).catch(() => undefined);
      else void castLoad(castStartAt(position, wantedStart.current), audioIndex).catch(castFailed);
    } else if (!client && castingRef.current) {
      castingRef.current = false;
      // Where the TV was (also when casting was stopped on the TV or while the app was away).
      const at = tvPosition.current ?? position;
      tvPosition.current = null;
      void save(at, true);
      setCasting(false);
      setPlaying(false);
      if (answer && !ended) void load(answer, at, false).catch((err: unknown) => setProblem(errorMessage(err, t)));
    }
    // On connecting and disconnecting only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, answer !== null]);
  // The Chromecast went away before it got the title: play it on the phone after all.
  useEffect(() => {
    if (castNow === 'connected' || castingRef.current || !localSkipped.current || !answer) return;
    localSkipped.current = false;
    void load(answer, wantedStart.current ?? 0).catch((err: unknown) => setProblem(errorMessage(err, t)));
    // When the connection status changes only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [castNow]);
  // The TV's playing state and end (its position comes from onTvProgress below).
  const castState = mediaStatus?.playerState ?? null;
  const castIdle = mediaStatus?.idleReason ?? null;
  useEffect(() => {
    if (!casting || castState === null) return;
    setPlaying(castState === MediaPlayerState.PLAYING);
    setLoading(castState === MediaPlayerState.LOADING || castState === MediaPlayerState.BUFFERING);
    if (castState === MediaPlayerState.IDLE && castIdle === MediaPlayerIdleReason.FINISHED && !ended) finished();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [casting, castState, castIdle]);
  // Another subtitle picked while casting: shown on the TV.
  useEffect(() => {
    if (!casting || !client) return;
    if (tvSubtitleKey(mediaStatus?.activeTrackIds, castSession.current?.session ?? null) === (subtitle?.key ?? null)) return;
    subtitleSent.current = { key: subtitle?.key ?? null, until: Date.now() + 5000 };
    void client.setActiveTrackIds(castTrackIds(castSession.current?.session ?? null, subtitle?.key ?? null)).catch(() => undefined);
    // When the choice here changes only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [casting, client, subtitle]);
  // A subtitle chosen on the TV (its remote): shown here and remembered, as if chosen here. Its first
  // report for a title is what it was given, not a choice (see tvChanged). "Off" from the TV is not
  // taken: Google's framework reports it when it loses the track (loading, a seek).
  const tvSeen = useRef<TvSeen | null>(null);
  useEffect(() => {
    if (!casting || !answer || castLoading.current || tvFile.current !== item.fileId) return;
    const key = tvSubtitleKey(mediaStatus?.activeTrackIds, castSession.current?.session ?? null);
    const sent = subtitleSent.current;
    if (key === undefined || (sent && key !== sent.key && Date.now() < sent.until)) return;
    if (!tvChanged(tvSeen, item.fileId, 'subtitle', key)) return;
    subtitleSent.current = null;
    if (key === null || key === (subtitleRef.current?.key ?? null)) return;
    const option = answer.subtitles.find((o) => o.key === key);
    if (!option) return;
    setSubtitle(option);
    void rememberSubtitle(choiceFor(option));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [casting, mediaStatus?.activeTrackIds, answer]);
  // The TV started another title itself (the next episode): this screen follows it.
  const lastTvFile = useRef<number | null>(null);
  useEffect(() => {
    const tv = tvMedia(mediaStatus?.mediaInfo);
    const before = lastTvFile.current;
    if (tv) lastTvFile.current = tv.fileId;
    const next = casting && !castLoading.current ? followTv(before, tv, item.fileId) : null;
    if (next) router.replace(`/play/${next.kind}/${next.id}?tv=1`);
    // An audio track chosen on the TV (its menu) is remembered for the next title too.
    else if (casting && tv?.fileId === item.fileId && tv.audioIndex !== null && tvChanged(tvSeen, item.fileId, 'audio', tv.audioIndex) && tv.audioIndex !== audioIndex) {
      const track = answer?.file.audioTracks.find((x) => x.index === tv.audioIndex);
      if (track) void rememberAudio(track.language);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [casting, mediaStatus?.mediaInfo]);

  // ---------------------------------------------------------------- progress
  const save = useCallback(
    async (pos: number, force = false) => {
      if (!duration || checkingElsewhere.current || (!force && Date.now() - lastSave.current < SAVE_EVERY_MS)) return;
      lastSave.current = Date.now();
      // A new stream that has not reached its place yet says 0: the place it is going to counts.
      const at = castingRef.current ? pos : carryPosition(heldAt.current, pendingSeek.current, pos);
      // Not sent now: kept on the device, and saved again at the next moment.
      if (await sendSpot(api, { [item.kind === 'movie' ? 'movieId' : 'episodeId']: item.id, positionSec: Math.round(at), durationSec: Math.round(duration) })) savedPos.current = Math.round(at);
    },
    [api, duration, item.kind, item.id],
  );
  useEffect(() => {
    if (!playing || casting) return;
    begun.current = true;
    void save(position);
  }, [playing, casting, position, save]);
  // While casting: shown and saved straight from the TV's progress reports (every 10 s at most), so it
  // also happens while the app is in the background.
  onTvProgress.current = (streamSec) => {
    if (!castingRef.current) return;
    const at = tvFilePosition(offset, streamSec);
    // The TV is on another file (it started the next episode itself, and saves that one).
    if (at === null || (tvFile.current !== null && tvFile.current !== item.fileId)) return;
    // Not before the TV got to the resume point: it keeps its resume point otherwise.
    tvSettled.current = castSettled(tvSettled.current, at, tvStartedAt.current);
    if (!tvSettled.current) return;
    tvPosition.current = at;
    begun.current = true;
    setTime(streamSec);
    void save(at);
  };
  // The last known position, for saving when leaving (the native player may be gone by then).
  const saveRef = useRef<() => unknown>(() => undefined);
  // Opened and left (or paused) before anything played: the saved resume point stays as it was.
  // Only a spot that moved since the last save: a player left paused does not undo what was watched
  // elsewhere meanwhile (it used to save its own, older spot when it closed).
  saveRef.current = () => (begun.current && savesOnLeave(position, savedPos.current) ? save(position, true) : undefined);
  // Playing again after a long pause: where was this title watched meanwhile, on another device?
  useEffect(() => {
    if (casting) return;
    if (!playing) {
      if (begun.current && pausedAt.current === null) pausedAt.current = Date.now();
      return;
    }
    const since = pausedAt.current;
    pausedAt.current = null;
    if (since === null || Date.now() - since < LONG_PAUSE_MS) return;
    checkingElsewhere.current = true;
    const key = item.kind === 'movie' ? 'movieId' : 'episodeId';
    void api
      .get<Array<{ movieId: number | null; episodeId: number | null; positionSec: number; completed: boolean }>>('/api/progress')
      .then((rows) => {
        const target = watchedElsewhere(savedPos.current, rows.find((r) => r[key] === item.id));
        checkingElsewhere.current = false;
        if (target === null) return;
        savedPos.current = target;
        seekToRef.current(target);
      })
      .catch(() => {
        checkingElsewhere.current = false;
      });
  }, [playing, casting, api, item.kind, item.id]);
  useEffect(() => {
    if (!playing && answer) void saveRef.current();
  }, [playing, answer]);
  // On leaving: save, then refresh the lists (Continue Watching, progress bars) with the new position.
  useEffect(
    () => () => {
      void Promise.resolve(saveRef.current()).finally(() => void qc.invalidateQueries({ queryKey: [serverUrl] }));
    },
    [qc, serverUrl],
  );

  // ---------------------------------------------------------------- skip intro / credits
  const modes = { recap: prefs?.skipRecap ?? prefs?.skipIntro ?? 'ask', intro: prefs?.skipIntro ?? 'ask', credits: prefs?.skipCredits ?? 'ask' };
  const skip = answer && !loading ? skipAt(item.segments, item.fileId, position, modes) : null;
  // Skipped automatically once, then watched again (seeked back into it): offer the button instead.
  const askSkip = skip && !justSkipped(skip, doneSkip.current, position) && (skip.mode === 'ask' || autoSkipped.current.has(skip.kind)) ? skip : null;
  const goNext = useCallback(() => {
    if (item.next) router.replace(`/play/episode/${item.next.id}?t=0`);
  }, [item.next]);

  // ---------------------------------------------------------------- next episode
  // Offered when the credits begin (or in the last seconds), with a countdown unless dismissed.
  const upNextAt = item.next ? upNextStart(item.segments, item.fileId, duration, autoNext ?? NEXT_COUNTDOWN) : null;
  const nearEnd = upNextAt !== null && position >= upNextAt;
  // Only after playing up to that moment: starting (or jumping) straight into the credits does not
  // start the countdown — then it waits for the end of the episode.
  const reachedEnd = useRef(false);
  const lastPosition = useRef<number | null>(null);
  useEffect(() => {
    if (!playing || loading || upNextAt === null) return;
    const before = lastPosition.current;
    lastPosition.current = position;
    if (before !== null && before < upNextAt && position >= upNextAt && position - before < 5) reachedEnd.current = true;
    if (position < upNextAt) reachedEnd.current = false;
  }, [position, playing, loading, upNextAt]);
  useEffect(() => {
    if (!item.next || nextDismissed || autoNext === null) return;
    if (nearEnd && playing && reachedEnd.current && !castingRef.current) setCountdown((c) => c ?? autoNext);
    // Seeking back out of the end cancels it.
    if (!nearEnd && !ended) setCountdown(null);
  }, [nearEnd, playing, ended, item.next, nextDismissed, position, autoNext]);
  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      goNext();
      return;
    }
    // Paused before the end: the countdown waits too.
    if (!playing && !ended) return;
    const timer = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [countdown, playing, ended, goNext]);

  // ---------------------------------------------------------------- controls
  // Hidden after a few seconds without touching them (counted from the last touch, not the last
  // time update — those come twice a second).
  const [touched, setTouched] = useState(0);
  const poke = () => setTouched((n) => n + 1);
  // On a TV the row of buttons goes with them; an open menu stays.
  const [tv, setTv] = useState(initialTvState);
  useEffect(() => {
    if (!controls || !playing || menu || tv.open === 'menu' || scrub !== null) return;
    const timer = setTimeout(() => {
      setControls(false);
      setTv((s) => (s.open === 'bar' ? { ...s, open: 'none' } : s));
    }, TV ? TV_CONTROLS_MS : HIDE_CONTROLS_MS);
    return () => clearTimeout(timer);
  }, [controls, playing, menu, tv.open, scrub, touched]);

  const seekTo = useCallback(
    (target: number) => {
      if (!answer) return;
      const tt = Math.max(0, Math.min(Math.max(0, duration - 1), target));
      // A seek of the viewer's own: a part skipped before may be offered again.
      doneSkip.current = null;
      setEnded(false);
      setTouched((n) => n + 1);
      if (castingRef.current) {
        // A repackaged stream is loaded again from there; a file as it is seeks on the TV.
        if (castSession.current?.session.decision.seek === 'restart') void castLoad(tt, castSession.current.audio).catch(castFailed);
        else {
          void client?.seek({ position: tt, resumeState: 'play' });
          setTime(tt);
        }
        return;
      }
      if (answer.decision.seek === 'restart') {
        // The new stream takes a moment (the server starts it at the keyframe before): the bar and the
        // time jump there now, with the spinner, and the old picture stops instead of playing on.
        setSeekingTo(tt);
        setLoading(true);
        switchEvent({ type: 'start', reason: 'seek' });
        player.pause();
        void load(answer, tt).catch((err) => {
          switchEvent({ type: 'failed' });
          setProblem(errorMessage(err, t));
        });
      }
      else {
        player.currentTime = tt;
        // Show the new position straight away instead of after the next time update.
        setTime(tt);
      }
    },
    [answer, duration, load, player, client, castLoad, castFailed, t],
  );
  seekToRef.current = seekTo;

  // ---------------------------------------------------------------- Cast Connect (on a TV)
  // A phone or browser cast to this TV: they see what plays here and control it (CastConnect.kt
  // ignores all this until a sender cast to the TV).
  const castKeys = castSubtitleKeys(answer?.subtitles ?? []);
  useEffect(() => {
    if (!TV || !CastReceiver || !answer) return;
    const tracks = castKeys.map((key, i) => {
      const option = answer.subtitles.find((o) => o.key === key)!;
      return { id: i + 1, name: option.label, language: option.language ?? null };
    });
    // No artwork: the server's images need its sign-in, which senders do not have.
    void CastReceiver.castMedia(item.title, item.subtitle, null, Math.max(0, duration - given.offset), castConnectData(item, audioIndex), tracks).catch(() => undefined);
    // When the title, its subtitles or the audio track change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answer, audioIndex]);
  const castTick = Math.floor(position / 5);
  useEffect(() => {
    if (!TV || !CastReceiver || !answer) return;
    void CastReceiver.castStatus(castPlayerState({ playing, loading }), Math.max(0, position - given.offset), castTrackIdsFor(subtitle?.key ?? null, castKeys)).catch(() => undefined);
    // On a change of state or subtitle, and every 5 s of playing (senders count on from the state).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answer, playing, loading, castTick, subtitle?.key]);
  const castAt = useRef(0);
  castAt.current = position;
  useEffect(() => () => void CastReceiver?.castStatus('idle', Math.max(0, castAt.current - given.offset), []).catch(() => undefined), []);
  const onCastCommand = useRef<(c: CastCommand) => void>(() => undefined);
  onCastCommand.current = (c) => {
    if (c.type === 'play') player.play();
    else if (c.type === 'pause') player.pause();
    else if (c.type === 'seek') seekTo(c.position + given.offset);
    else if (c.type === 'stop') router.back();
    else if (c.type === 'subtitle') {
      const key = castSubtitleFor(c.trackId, castKeys);
      if (key === undefined) return;
      const option = key === null ? null : subtitleOptions.find((o) => o.key === key) ?? null;
      if (key !== null && !option) return;
      // A choice made on the phone or browser: remembered here too.
      setSubtitle(option);
      void rememberSubtitle(choiceFor(option));
    }
  };
  useEffect(() => {
    if (!TV || !CastReceiver) return;
    const sub = CastReceiver.addListener('onCastCommand', (c) => onCastCommand.current(c));
    return () => sub.remove();
  }, []);

  // Always-skip: once per part and item, as on the website; credits with nothing after them go
  // straight to the next episode when there is one.
  useEffect(() => {
    if (!skip || skip.mode !== 'always' || autoSkipped.current.has(skip.kind)) return;
    if (skip.kind === 'credits' && skip.toNext && item.next) {
      // Without autoplay (Account → Playback) the episode just plays to its end, as on the website.
      if (autoNext === null) return;
      // Straight on to the next episode only when the credits were reached by watching, not when
      // playback started inside them.
      if (!reachedEnd.current) return;
      autoSkipped.current.add(skip.kind);
      goNext();
      return;
    }
    autoSkipped.current.add(skip.kind);
    seekTo(skip.to);
    doneSkip.current = { kind: skip.kind, to: skip.to };
  }, [skip, item.next, goNext, seekTo, position, autoNext]);

  const toggle = () => {
    poke();
    if (castingRef.current) {
      if (ended) seekTo(0);
      else if (playing) void client?.pause();
      else void client?.play();
      return;
    }
    if (ended) {
      seekTo(0);
      player.play();
    } else if (playing) player.pause();
    else player.play();
  };

  /** Back or forward by the step; quick taps add up from where the previous one aimed. */
  const seekBy = (side: 'back' | 'forward') => {
    const p = addSeek(seekRun.current, Date.now(), seekingTo ?? position, side === 'back' ? -seekStep : seekStep, duration);
    seekRun.current = p;
    seekTo(p.target);
    setSeekFlash({ side, total: p.total, at: p.at });
  };

  // A tap shows or hides the controls; a double tap on the left or right third seeks by the step
  // (every further tap there adds another step).
  const lastTap = useRef({ at: 0, x: 0 });
  const onTap = (e: GestureResponderEvent) => {
    const now = Date.now();
    const x = e.nativeEvent.pageX;
    const prev = lastTap.current;
    lastTap.current = { at: now, x };
    poke();
    if (now - prev.at < DOUBLE_TAP_MS && Math.abs(x - prev.x) < 80 && screenWidth.current > 0) {
      const side = x < screenWidth.current / 3 ? 'back' : x > (screenWidth.current * 2) / 3 ? 'forward' : null;
      if (side) {
        // Undo the first tap's show/hide and seek instead.
        setControls((c) => !c);
        seekBy(side);
        return;
      }
    }
    setControls((c) => !c);
  };
  const screenWidth = useRef(0);
  useEffect(() => {
    if (!seekFlash) return;
    const timer = setTimeout(() => setSeekFlash(null), SEEK_COMBINE_MS);
    return () => clearTimeout(timer);
  }, [seekFlash]);

  const audioTracks = answer?.file.audioTracks ?? [];
  // At the credits (or the last seconds) and at the end, also without a countdown (autoplay off), as
  // on the website; *Watch credits* puts it away until the end.
  const showNext = Boolean(item.next && !casting && (countdown !== null || ended || (nearEnd && !nextDismissed)));
  // The end of an episode with a next one (as on the website): the picture moves into the top left
  // corner and keeps playing there, the next episode's card sits at the bottom right.
  // The end of a movie (as on the website): the picture moves into the corner while the credits play,
  // with "Watch this too" at the bottom right; a scene after the credits plays full size again.
  const movieEnd = item.kind === 'movie' ? movieEndWindow(item.segments, item.fileId, duration) : null;
  const showMovieEnd = movieEnd !== null && !casting && !remote && !movieEndDismissed && !ended && position >= movieEnd.from && position < movieEnd.until;
  const suggestion = useQuery({
    queryKey: [serverUrl, 'movie-suggestion', item.id],
    queryFn: () => api.get<{ suggestion?: MovieSuggestion | null }>(`/api/movies/${item.id}/suggestion`).then((r) => r.suggestion ?? null),
    // Asked a minute before the card shows, so it is there in time.
    enabled: movieEnd !== null && position >= movieEnd.from - 60,
    staleTime: 5 * 60_000,
  });
  /** *Play* on the card at the end of a movie: the suggested movie (it asks to resume if it was started). */
  const playSuggestion = () => {
    if (suggestion.data) router.replace(`/play/movie/${suggestion.data.id}`);
  };
  const endCard = showNext || showMovieEnd;
  const postPlay = endCard && !remote;
  /** Watch the credits: the picture full size again, the card away (as dismissing it before). */
  const stayForCredits = () => {
    if (showMovieEnd) {
      setMovieEndDismissed(true);
      return;
    }
    setNextDismissed(true);
    setCountdown(null);
  };
  const win = useWindowDimensions();
  const small = shrunkFrame(win.width, win.height, TV);
  // Ready before it is needed: the next episode starts without waiting for its details.
  const nextId = postPlay ? item.next?.id : undefined;
  useEffect(() => {
    if (nextId === undefined) return;
    void qc.prefetchQuery({ queryKey: [serverUrl, 'play-item', 'episode', String(nextId)], queryFn: () => loadPlayItem(api, t, 'episode', String(nextId)), staleTime: PREFETCHED_FOR_MS, gcTime: PREFETCHED_FOR_MS });
  }, [nextId, qc, serverUrl, api, t]);
  /** *Episodes*: the show's page (which opens on the season to watch next). */
  const showEpisodes = item.showId ? () => router.dismissTo(`/show/${item.showId}`) : undefined;
  const wasPostPlay = useRef(postPlay);
  if (wasPostPlay.current !== postPlay) {
    // The next layout (the picture shrinking or growing back) moves smoothly instead of jumping.
    wasPostPlay.current = postPlay;
    LayoutAnimation.configureNext(LayoutAnimation.create(600, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.scaleXY));
  }
  /** The spot a new stream starts at: the one held by a change still under way, else where the viewer is. */
  const holdPosition = () => {
    if (castingRef.current) return position;
    const at = carryPosition(heldAt.current, pendingSeek.current, position);
    heldAt.current = at;
    return at;
  };
  /** Another audio track picked (menu or TV remote): remembered for the next title too. */
  const chooseAudio = (index: number) => {
    const track = audioTracks.find((a) => a.index === index);
    if (track) void rememberAudio(track.language);
    if (index === audioIndex) return;
    const at = holdPosition();
    if (!castingRef.current) switchEvent({ type: 'start', reason: 'audio' });
    void decide(at, index);
  };
  /** Another audio mode: saved with the account first (the server reads it), then the stream restarts here. */
  const chooseAudioMode = async (mode: AudioMode) => {
    if (mode === audioMode) return;
    const before = audioMode;
    const at = holdPosition();
    setAudioMode(mode);
    // The sound changes with a new stream: the player stops here and says so until it plays again.
    if (!castingRef.current) {
      switchEvent({ type: 'start', reason: 'voices' });
      player.pause();
    }
    try {
      await api.put('/api/account/preferences', { audioMode: mode });
    } catch (err) {
      // Not saved (server unreachable): it stays as it was, and plays on.
      setAudioMode(before);
      switchEvent({ type: 'failed' });
      if (!castingRef.current) player.play();
      dialog.alert(t('common.error'), errorMessage(err, t));
      return;
    }
    qc.setQueryData<Prefs>([serverUrl, 'account-prefs'], (current) => (current ? { ...current, audioMode: mode } : current));
    // Casting: a new session for the TV (its stream carries the conversion).
    if (castingRef.current) castSession.current = null;
    void decide(at, audioIndex ?? undefined);
  };
  /** Another quality: kept on this device, and the stream restarts here (not while casting: the TV decides). */
  const chooseQuality = (next: Quality) => {
    if (next === quality) return;
    setQuality(next);
    capsRef.current = { ...capsRef.current, quality: next };
    void storedDevicePrefs()
      .then((stored) => storeDevicePrefs({ ...stored, quality: next }))
      .then(() => qc.setQueryData<DevicePrefs>(['device-prefs'], (current) => (current ? { ...current, quality: next } : current)));
    if (castingRef.current) return;
    const at = holdPosition();
    newQuality.current = true;
    switchEvent({ type: 'start', reason: 'quality' });
    player.pause();
    void decide(at, audioIndex ?? undefined);
  };
  /**
   * Another speed. Sound that goes to the TV or soundbar untouched only plays at its own speed, so
   * then the server converts it for the rest of this title.
   */
  const chooseSpeed = (next: number) => {
    if (next === speed) return;
    setSpeed(next);
    if (next === 1 || castingRef.current || !passedThrough(answer, decoders)) return;
    capsRef.current = withoutAudio(capsRef.current, Object.keys(decoders?.passthrough ?? {}));
    const at = holdPosition();
    switchEvent({ type: 'start', reason: 'sound' });
    player.pause();
    void decide(at, audioIndex ?? undefined);
  };
  const qualityNames = { auto: t('player.quality.auto'), original: t('player.quality.original') };
  const qualityNow = `${t('player.quality')}: ${qualityText(quality, answer?.quality, qualityNames)}`;
  const skipNow = () => {
    if (!askSkip) return;
    if (askSkip.kind === 'credits' && askSkip.toNext && item.next) goNext();
    else {
      seekTo(askSkip.to);
      doneSkip.current = { kind: askSkip.kind, to: askSkip.to };
    }
  };

  // ---------------------------------------------------------------- TV remote
  // On Android TV / Google TV the remote drives the player (lib/tvRemote.ts): RemoteKeys passes the
  // arrows, OK and media keys, Back comes through BackHandler.
  // Searching OpenSubtitles on the TV (the "Online" tab): only once the tab is visited, in the viewer's language first.
  const onlineCycle = languageCycle([prefs?.subtitleLanguage ?? '', prefs?.subtitleFallback ?? '', language], language);
  const [onlineLanguage, setOnlineLanguage] = useState(() => defaultOnlineLanguage(prefs?.subtitleLanguage, prefs?.subtitleFallback, language));
  const [onlineVisited, setOnlineVisited] = useState(false);
  const pickFetched = (option: SubtitleOption) => {
    setFetchedSubs((list) => (list.some((x) => x.key === option.key) ? list : [...list, option]));
    chooseSubtitle(option);
  };
  const online = useOnlineSubtitles(answer?.file.id ?? 0, onlineLanguage, TV && onlineVisited && Boolean(answer?.onlineSubtitles), pickFetched);
  const onlineList = onlineLines(online.q.data?.results, online.q.isError || online.fetch.isError ? 'error' : online.q.data ? 'ready' : 'loading');
  useEffect(() => {
    if (tv.open === 'menu' && tv.tab === 'online') setOnlineVisited(true);
  }, [tv.open, tv.tab]);
  // Asking Bazarr for a better subtitle (the phone's menu and the TV's "Improve" tab): what it makes is chosen.
  const pickImproved = (option: SubtitleOption) => {
    setFetchedSubs((list) => withImproved(list, option));
    chooseSubtitle(option);
  };
  const improveWanted = defaultOnlineLanguage(prefs?.subtitleLanguage, prefs?.subtitleFallback, language);
  const improve = useImproveSubtitles(answer?.file.id ?? 0, TV && !casting, improveWanted, pickImproved);
  const improveInfo = improve.q.data?.available ? improve.q.data : null;
  const improveList = improveLines(improve.choice.action);

  const tvContext: TvContext = {
    // The audio menu always has a choice: the file's tracks, then the audio modes.
    buttons: tvButtons({ audioTracks: audioTracks.length + AUDIO_MODES.length, hasNext: Boolean(item.next) }),
    tabs: tvTabs({ audioTracks: audioTracks.length + AUDIO_MODES.length, online: Boolean(answer?.onlineSubtitles) && !casting, improve: Boolean(improveInfo) && !casting }),
    // Style: the look, then the timing (earlier, later, none). Audio: tracks, audio modes, the speed, the quality,
    // and for an episode last a line to report an intro or credits that is not right.
    items: { subtitles: subtitleOptions.length + 1, style: STYLE_LINES.length + SYNC_LINES.length, online: onlineList.length, improve: improveList.length, audio: qualityLine(audioTracks.length) + 1 + (episode ? 1 : 0) },
    selected: { subtitles: subtitle ? subtitleOptions.findIndex((o) => o.key === subtitle.key) + 1 : 0, audio: Math.max(0, audioTracks.findIndex((a) => a.index === audioIndex)) },
    skip: skipOffered(Boolean(askSkip), endCard),
    upNext: endCard,
    upNextButtons: showMovieEnd ? movieEndButtons(Boolean(suggestion.data)) : upNextButtons(ended, Boolean(item.showId)),
    upNextBackLeaves: showMovieEnd,
    resumeAsk: resumeAsk !== null,
    // The language line (OK: the next language), the speed and the quality keep the menu open.
    stays: (tab, index) => tab === 'improve' || (tab === 'online' && onlineList[index]?.kind !== 'result') || (tab === 'audio' && (index === speedLine(audioTracks.length) || index === qualityLine(audioTracks.length))),
  };
  const onRemote = useRef<(key: RemoteKey) => boolean>(() => false);
  onRemote.current = (key) => {
    const r = pressKey(tv, key, tvContext);
    setTv(r.state);
    if (!r.handled) return false;
    poke();
    setControls(true);
    const a = r.action;
    if (a?.type === 'toggle') toggle();
    else if (a?.type === 'step') seekBy(a.side);
    else if (a?.type === 'seek') seekTo(position + a.by);
    else if (a?.type === 'skip') skipNow();
    else if (a?.type === 'next') {
      if (showMovieEnd) playSuggestion();
      else goNext();
    } else if (a?.type === 'leave') router.back();
    else if (a?.type === 'episodes') showEpisodes?.();
    else if (a?.type === 'exit') router.back();
    else if (a?.type === 'resume') answerResume(a.fromStart);
    else if (a?.type === 'dismissNext') stayForCredits(); else if (a?.type === 'pick' && a.tab === 'subtitles') chooseSubtitle(a.index === 0 ? null : subtitleOptions[a.index - 1] ?? null);
    else if (a?.type === 'pick' && a.tab === 'style') {
      const line = STYLE_LINES[a.index];
      const sync = SYNC_LINES[a.index - STYLE_LINES.length];
      if (line) changeStyle(nextStyleValue(styleRef.current, line));
      else if (sync) changeDelay(syncPick(subDelay, sync));
    } else if (a?.type === 'pick' && a.tab === 'online') {
      const line = onlineList[a.index];
      if (line?.kind === 'language') setOnlineLanguage(nextLanguage(onlineCycle, onlineLanguage));
      else if (line?.kind === 'result') online.choose(line.result);
    } else if (a?.type === 'pick' && a.tab === 'improve' && improveInfo) {
      const line = improveList[a.index];
      const c = improve.choice;
      const subs = improveInfo.subtitles ?? [];
      const targets = targetLanguages(improveInfo, c);
      if (line === 'action') improve.setChoice({ ...c, action: nextOf(IMPROVE_ACTIONS, c.action) });
      else if (line === 'subtitle' && subs.length) improve.setChoice({ ...c, subtitle: nextOf(subs.map((x) => x.key), c.subtitle) });
      else if (line === 'language' && targets.length) improve.setChoice({ ...c, language: nextOf(targets.map((x) => x.code), c.language) });
      else if (line === 'start' && improve.ready) improve.start.mutate();
    } else if (a?.type === 'pick' && a.tab === 'audio' && a.index === speedLine(audioTracks.length)) {
      chooseSpeed(nextSpeed(speed));
    } else if (a?.type === 'pick' && a.tab === 'audio' && a.index === qualityLine(audioTracks.length)) {
      chooseQuality(nextQuality(quality));
    } else if (a?.type === 'pick' && a.tab === 'audio' && a.index === reportLine(audioTracks.length, episode)) {
      reportProblem();
    } else if (a?.type === 'pick' && a.tab === 'audio') {
      const pick = audioMenuPick(a.index, audioTracks.length);
      if (pick?.kind === 'track') chooseAudio(audioTracks[pick.index]!.index);
      else if (pick?.kind === 'mode') void chooseAudioMode(pick.mode);
    }
    return true;
  };
  useEffect(() => {
    if (!TV) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => onRemote.current('back'));
    return () => sub.remove();
  }, []);
  // Leaving the player (Back, or after the last episode): the button or poster that opened it takes
  // the focus again, so the remote keeps working on the screen underneath.
  useEffect(() => () => {
    if (TV) tvFocus.restore();
  }, []);

  if (problem) return <Problem message={problem} />;

  // While casting the TV shows the subtitles.
  // While the Style tab is open on the TV, a sample shows the change when no line is on screen.
  const text = cueText || (TV && tv.open === 'menu' && tv.tab === 'style' ? t('subtitleStyle.previewText') : '');
  // On a TV the subtitles go above the bar while it shows (it is taller than the phone's controls).
  const tvBarShown = TV && (controls || !playing || tv.open !== 'none');
  const subtitleAt = TV ? tvSubtitleBottom(subStyle, screenHeight, tvBarShown) : subtitleBottom(subStyle, screenHeight, controls);
  // On the TV the menu covers the right side: subtitles stay left of it, not over the lines.
  const subtitleRight = TV && tv.open === 'menu' ? TV_MENU_WIDTH + 24 : 24;
  const subtitleView = text ? (
    <View pointerEvents="none" style={{ position: 'absolute', left: 24, right: subtitleRight, bottom: subtitleAt + insets.bottom, alignItems: 'center' }}>
      <Text style={subtitleTextStyle(subStyle, screenHeight)}>{text}</Text>
    </View>
  ) : subLoad && !casting ? (
    <View pointerEvents="none" accessibilityRole="alert" style={{ position: 'absolute', left: 24, right: 24, bottom: subtitleAt + insets.bottom, alignItems: 'center' }}>
      <Text style={{ color: subLoad === 'error' ? '#ff9aa8' : '#fff', fontSize: TV ? 22 : 15, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 999, overflow: 'hidden', paddingHorizontal: TV ? 26 : 16, paddingVertical: TV ? 12 : 8 }}>
        {subLoad === 'error' ? t('player.subtitleFailed') : t('player.subtitleLoading')}
      </Text>
    </View>
  ) : null;
  const shown = scrub ?? seekingTo ?? position;
  return (
    <View style={{ flex: 1 }} onLayout={(e) => {
        screenWidth.current = e.nativeEvent.layout.width;
        setScreenHeight(e.nativeEvent.layout.height);
      }}>
      {postPlay && <UpNextBackdrop path={showMovieEnd ? (suggestion.data?.backdropPath ?? item.artwork) : (item.next?.stillPath ?? item.showBackdrop ?? item.artwork)} />}
      <View style={postPlay ? { position: 'absolute', ...small, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#000', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' } : { flex: 1 }}>
        <VideoView player={player} style={{ flex: 1 }} nativeControls={false} contentFit="contain" allowsPictureInPicture={false} />
      </View>
      {remote && (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 }}>
          <Feather name="cast" size={48} color={colors.accent} />
          <Text style={{ color: '#fff', fontSize: 18, fontWeight: '700', textAlign: 'center' }}>{castDevice?.friendlyName ? t('player.castingTo', { device: castDevice.friendlyName }) : t('player.casting')}</Text>
          <Text style={{ color: colors.muted, textAlign: 'center' }}>{t('player.castingHint')}</Text>
        </View>
      )}
      {!TV && !postPlay && subtitleView}
      {seekFlash && (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, [seekFlash.side === 'back' ? 'left' : 'right']: 48, justifyContent: 'center' }}>
          <View style={{ backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 999, paddingVertical: 14, paddingHorizontal: 18, alignItems: 'center', gap: 4 }}>
            <Feather name={seekFlash.side === 'back' ? 'rotate-ccw' : 'rotate-cw'} size={28} color="#fff" />
            <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>{seekFlash.total > 0 ? `+${seekFlash.total}` : `−${Math.abs(seekFlash.total)}`}</Text>
          </View>
        </View>
      )}
      {reconnecting && !switching && (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }}>
          <View accessibilityLiveRegion="polite" style={{ backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 16, paddingVertical: TV ? 18 : 14, paddingHorizontal: TV ? 28 : 20, alignItems: 'center', gap: 10 }}>
            <ActivityIndicator color="#fff" size="large" />
            <Text style={{ color: '#fff', fontWeight: '600', fontSize: TV ? 20 : 16 }}>{t('player.reconnecting')}</Text>
          </View>
        </View>
      )}
      {switching && (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }}>
          <View accessibilityLiveRegion="polite" style={{ backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 16, paddingVertical: TV ? 18 : 14, paddingHorizontal: TV ? 28 : 20, alignItems: 'center', gap: 10 }}>
            <ActivityIndicator color="#fff" size="large" />
            <Text style={{ color: '#fff', fontWeight: '600', fontSize: TV ? 20 : 16 }}>{t(switchLabel(switching.reason))}</Text>
          </View>
        </View>
      )}
      {TV ? (
        <>
          <RemoteKeys style={{ position: 'absolute', top: 0, left: 0, width: 1, height: 1 }} onKey={(e) => {
            // A held key repeats quickly: every third repeat counts (each jump may restart a converted stream).
            idle.touch();
            if (e.nativeEvent.repeat % 3 !== 0) return;
            const key = remoteKey(e.nativeEvent.keyCode);
            if (key) onRemote.current(key);
          }} />
          <TvPlayer
            title={item.title}
            subtitle={item.subtitle}
            position={seekingTo ?? position}
            duration={duration}
            thumbnails={thumbnails}
            seeking={seekFlash !== null || seekingTo !== null}
            playing={playing}
            loading={showsPlainSpinner(loading, switching ?? reconnecting)}
            ended={ended}
            visible={tvBarShown && resumeAsk === null && !postPlay}
            overlayBottom={tvBarShown ? TV_BAR_HEIGHT + 16 : 48}
            state={tv}
            buttons={tvContext.buttons}
            tabs={tvContext.tabs}
            lines={{
              subtitles: [t('player.off'), ...subtitleOptions.map(subtitleLabel)],
              style: [
                ...STYLE_LINES.map((line) => `${t(`subtitleStyle.${line}`)}: ${styleValueLabel(subStyle, line, t)}`),
                `${t('subtitleStyle.syncEarlier')} · ${delayText(subDelay, t)}`,
                t('subtitleStyle.syncLater'),
                t('subtitleStyle.syncReset'),
              ],
              online: onlineList.map((line) =>
                line.kind === 'language'
                  ? `${t('onlineSubs.language')}: ${languageName(onlineLanguage, language)}`
                  : line.kind === 'status'
                    ? online.q.isError ? errorMessage(online.q.error, t) : online.fetch.isError ? errorMessage(online.fetch.error, t) : online.q.data ? t('onlineSubs.none') : t('onlineSubs.searching')
                    : `${online.fetch.isPending && online.fetch.variables?.fileId === line.result.fileId ? '… ' : ''}${line.result.release || languageName(line.result.language, language)}${line.result.hashMatch ? ` · ${t('onlineSubs.matches')}` : ''}`,
              ),
              improve: improveList.map((line) => {
                const c = improve.choice;
                const job = improveInfo?.job;
                if (line === 'action') return `${t('bazarr.action')}: ${t(`bazarr.${c.action}`)}`;
                if (line === 'subtitle') return `${t('bazarr.subtitle')}: ${improveInfo?.subtitles?.find((x) => x.key === c.subtitle)?.label ?? t('bazarr.none')}`;
                if (line === 'language') return `${c.action === 'translate' ? t('bazarr.to') : t('bazarr.language')}: ${improveInfo?.languages?.find((x) => x.code === c.language)?.name ?? t('bazarr.none')}`;
                if (job?.state === 'running') return t(`bazarr.running.${job.action}`);
                if (improve.start.isError) return errorMessage(improve.start.error, t);
                return improve.start.isPending ? `… ${t('bazarr.start')}` : t('bazarr.start');
              }),
              audio: [...audioTracks.map((a) => audioLabel(a, t)), ...AUDIO_MODES.map((m) => `${t('player.voices')} · ${t(`player.voiceMode.${m}`)}`), `${t('player.speed')}: ${speedLabel(speed, language)}`, qualityNow, ...(episode ? [t('report.title')] : [])],
            }}
            selected={tvContext.selected}
            checked={{ audio: [audioTracks.length + AUDIO_MODES.indexOf(audioMode)] }}
            marks={segmentMarks(item.segments, item.fileId, duration)}
            seekStep={seekStep}
            skipLabel={askSkip && skipOffered(true, endCard) ? skipLabel(askSkip.kind, t) : null /* never under the next-episode card */}
            captions={subtitle ? captionLabel(subtitle) : null}
            resume={resumeAsk !== null ? { at: resumeAsk } : null}
            upNext={showNext && item.next && !postPlay ? { label: `${episodeCode(item.next.seasonNumber, item.next.episodeNumber)}${item.next.title ? ` · ${item.next.title}` : ''}`, countdown: countdown ?? 0, ended } : null}
          />
          {/* Over the bar's shading, so they stay readable. */}
          {!postPlay && subtitleView}
        </>
      ) : (
      postPlay ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('player.watchCredits')} style={{ position: 'absolute', ...small }} onPress={stayForCredits} />
      ) : (
      <Pressable accessibilityLabel={t('player.tracks')} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={onTap}>
        {controls && (
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'space-between', paddingTop: 16 + insets.top, paddingBottom: 16 + insets.bottom, paddingLeft: 16 + insets.left, paddingRight: 16 + insets.right }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <IconButton name="arrow-left" label={t('player.back')} onPress={() => router.back()} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#fff', fontSize: 18, fontWeight: '700' }} numberOfLines={1}>{item.title}</Text>
                {item.subtitle ? <Text style={{ color: colors.muted }} numberOfLines={1}>{item.subtitle}</Text> : null}
              </View>
              <CastIcon />
              <IconButton name="message-square" label={t('player.tracks')} onPress={() => setMenu(true)} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 40 }}>
              <IconButton name="rotate-ccw" label={t('player.backSeconds', { n: seekStep })} onPress={() => seekBy('back')} size={30} />
              {showsPlainSpinner(loading, switching ?? reconnecting) ? <ActivityIndicator color="#fff" size="large" /> : <IconButton name={playing ? 'pause' : ended ? 'rotate-cw' : 'play'} label={playing ? t('player.pause') : t('player.play')} onPress={toggle} size={44} />}
              <IconButton name="rotate-cw" label={t('player.forwardSeconds', { n: seekStep })} onPress={() => seekBy('forward')} size={30} />
            </View>
            <View style={{ gap: 4 }}>
              {scrub !== null && duration > 0 && <SeekPreview info={thumbnails} time={scrub} fraction={scrub / duration} width={176} bottom={40} />}
              <SeekBar position={seekingTo ?? position} duration={duration} onScrub={setScrub} onSeek={seekTo} label={t('player.seek')} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ color: '#fff' }}>{formatClock(shown)}</Text>
                <Text style={{ color: colors.muted }}>{formatClock(duration)}</Text>
              </View>
            </View>
          </View>
        )}
      </Pressable>
      )
      )}
      {/* Opened without saying where to start, with a point to resume from: as on the website, ask first. */}
      {!TV && resumeAsk !== null && (
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 }}>
          <View style={{ position: 'absolute', top: 16 + insets.top, left: 16 + insets.left }}>
            <IconButton name="arrow-left" label={t('player.back')} onPress={() => router.back()} />
          </View>
          <Text style={{ color: '#fff', fontSize: 18, fontWeight: '700', textAlign: 'center' }} numberOfLines={2}>{item.title}</Text>
          <Text style={{ color: colors.muted, textAlign: 'center' }}>{t('player.resumeAsk')}</Text>
          <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
            <Button label={t('player.resume', { time: formatClock(resumeAsk) })} onPress={() => answerResume(false)} />
            <Button label={t('player.fromStart')} variant="ghost" onPress={() => answerResume(true)} />
          </View>
        </View>
      )}
      {remote && (
        <CastRemotePanel
          rise={fromBar}
          title={item.title}
          subtitle={item.subtitle}
          device={castDevice?.friendlyName ?? null}
          artwork={item.poster ?? item.artwork}
          position={position}
          duration={duration}
          playing={playing}
          starting={!casting || loading}
          preparing={castPreparing}
          volume={mediaStatus?.volume ?? 1}
          muted={mediaStatus?.isMuted ?? false}
          insets={insets}
          onSeek={seekTo}
          onTogglePlay={toggle}
          onOpenTracks={() => setMenu(true)}
          onStop={() => void CastContext.getSessionManager().endCurrentSession(true)}
          onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          onVolume={(value) => void client?.setStreamVolume(value).catch(() => undefined)}
          onToggleMute={() => void client?.setStreamMuted(!(mediaStatus?.isMuted ?? false)).catch(() => undefined)}
        />
      )}
      {/* Skip intro / credits: visible with or without the controls, above them. */}
      {askSkip && !endCard && !casting && !TV && (
        <View style={{ position: 'absolute', right: 24 + insets.right, bottom: (controls ? 110 : 32) + insets.bottom }}>
          <Button label={skipLabel(askSkip.kind, t)} onPress={skipNow} />
        </View>
      )}
      {postPlay && showMovieEnd && (
        <MovieEndPanel
          suggestion={suggestion.data ?? null}
          tv={TV}
          focus={tv.nextFocus}
          compact={!TV && win.height < 500}
          insets={{ right: insets.right, bottom: insets.bottom }}
          onPlay={playSuggestion}
          onStay={stayForCredits}
          onLeave={() => router.back()}
        />
      )}
      {postPlay && item.next && (
        <UpNextPanel
          next={item.next}
          countdown={countdown}
          countdownTotal={autoNext ?? NEXT_COUNTDOWN}
          running={playing || ended}
          ended={ended}
          tv={TV}
          focus={tv.nextFocus}
          compact={!TV && win.height < 500}
          insets={{ right: insets.right, bottom: insets.bottom }}
          onPlay={goNext}
          onStay={stayForCredits}
          onEpisodes={showEpisodes}
        />
      )}
      <Modal visible={menu && !TV} transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={() => setMenu(false)} supportedOrientations={['landscape', 'portrait']}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'flex-end' }} onPress={() => setMenu(false)} accessibilityLabel={t('player.close')}>
          <Pressable style={{ width: 320 + insets.right, maxWidth: '90%', height: '100%', backgroundColor: colors.surface, paddingTop: 16 + insets.top, paddingBottom: 16 + insets.bottom, paddingLeft: 16, paddingRight: 16 + insets.right }} onPress={() => undefined}>
            <ScrollView contentContainerStyle={{ gap: 6 }}>
              <Text style={[styles.label, { marginBottom: 4 }]}>{t('player.audio')}</Text>
              {audioTracks.map((a) => (
                <Choice
                  key={a.index}
                  label={audioLabel(a, t)}
                  selected={a.index === audioIndex}
                  onPress={() => {
                    setMenu(false);
                    chooseAudio(a.index);
                  }}
                />
              ))}
              <Text style={[styles.label, { marginTop: 16, marginBottom: 4 }]}>{t('player.voices')}</Text>
              {AUDIO_MODES.map((m) => (
                <Choice
                  key={m}
                  label={t(`player.voiceMode.${m}`)}
                  selected={m === audioMode}
                  onPress={() => {
                    setMenu(false);
                    void chooseAudioMode(m);
                  }}
                />
              ))}
              <Text style={[styles.label, { marginTop: 16, marginBottom: 4 }]}>{t('player.subtitles')}</Text>
              <Choice label={t('player.off')} selected={!subtitle} onPress={() => chooseSubtitle(null)} />
              {subtitleOptions.map((s) => (
                <Choice key={s.key} label={subtitleLabel(s)} selected={subtitle?.key === s.key} onPress={() => chooseSubtitle(s)} />
              ))}
              {answer?.onlineSubtitles ? (
                <OnlineSubtitles
                  fileId={answer.file.id}
                  defaultLanguage={defaultOnlineLanguage(prefs?.subtitleLanguage, prefs?.subtitleFallback, language)}
                  activeKey={subtitle?.key ?? null}
                  onChosen={(option) => {
                    setFetchedSubs((list) => (list.some((x) => x.key === option.key) ? list : [...list, option]));
                    chooseSubtitle(option);
                  }}
                />
              ) : null}
              {answer && !casting && !TV ? <ImproveSubtitles fileId={answer.file.id} wanted={improveWanted} onResult={pickImproved} /> : null}
              {!casting && <>
              <Text style={[styles.label, { marginTop: 16, marginBottom: 4 }]}>{t('player.seekStep')}</Text>
              <Segmented
                label={t('player.seekStepHint')}
                value={String(seekStep)}
                onChange={(v) => {
                  const step = Number(v) as SeekStep;
                  setSeekStep(step);
                  void storeSeekStep(step);
                }}
                options={SEEK_STEPS.map((s) => [String(s), `${s} s`] as [string, string])}
              />
              <Text style={[styles.label, { marginTop: 16, marginBottom: 4 }]}>{t('player.speed')}</Text>
              <Segmented label={t('player.speed')} value={String(speed)} onChange={(v) => chooseSpeed(Number(v))} options={SPEEDS.map((n) => [String(n), speedLabel(n, language)] as [string, string])} />
              <Text style={[styles.label, { marginTop: 16, marginBottom: 4 }]}>{qualityNow}</Text>
              <Segmented
                label={t('player.quality')}
                value={quality}
                onChange={(v) => {
                  setMenu(false);
                  chooseQuality(v);
                }}
                options={QUALITIES.map((q) => [q, qualityName(q, qualityNames)] as [Quality, string])}
              />
              {answer?.quality?.limited && answer.quality.choice === quality ? <Text style={styles.muted}>{t('player.quality.limited')}</Text> : null}
              </>}
              <Text style={[styles.label, { marginTop: 16, marginBottom: 4 }]}>{t('subtitleStyle.title')}</Text>
              {styleSaveFailed && <Text style={styles.muted}>{t('subtitleStyle.accountSaveFailed')}</Text>}
              <Segmented label={t('subtitleStyle.castMode')} value={subStyle.castDefaults ? 'default' : 'custom'} onChange={(v) => changeStyle({ castDefaults: v === 'default' })} options={[['default', t('subtitleStyle.tvDefault')], ['custom', t('subtitleStyle.custom')]]} />
              {casting && <Text style={styles.muted}>{t('subtitleStyle.castLimitations')}</Text>}
              {casting && castStyleFallback && <Text style={styles.muted}>{t('subtitleStyle.castFallback')}</Text>}
              <Text style={styles.label}>{t('subtitleStyle.preview')}</Text>
              <View style={{ minHeight: 88, alignItems: 'center', justifyContent: 'center', backgroundColor: '#182332', padding: 8, borderRadius: radius.md }}>
                <Text style={subtitleTextStyle(casting ? (castStyleFallback ? TV_SUBTITLE_STYLE : castSubtitlePreview(subStyle)) : subStyle, 220)}>{t('subtitleStyle.previewText')}</Text>
              </View>
              <Segmented label={t('subtitleStyle.size')} value={subStyle.size} onChange={(v) => changeStyle({ size: v })} options={[['small', 'S'], ['medium', 'M'], ['large', 'L'], ['xlarge', 'XL']]} />
              <Segmented label={t('subtitleStyle.color')} value={subStyle.color} onChange={(v) => changeStyle({ color: v })} options={[['white', t('subtitleStyle.white')], ['yellow', t('subtitleStyle.yellow')]]} />
              <Segmented label={t('subtitleStyle.background')} value={subStyle.background} onChange={(v) => changeStyle({ background: v })} options={[['none', t('subtitleStyle.none')], ['translucent', t('subtitleStyle.dimmed')], ['solid', t('subtitleStyle.solid')]]} />
              <Segmented label={t('subtitleStyle.edge')} value={subStyle.edge} onChange={(v) => changeStyle({ edge: v })} options={[['shadow', t('subtitleStyle.shadow')], ['outline', t('subtitleStyle.outline')], ['none', t('subtitleStyle.none')]]} />
              <Stepper
                label={t('subtitleStyle.position')}
                hint={t('subtitleStyle.castLimitations')}
                value={subStyle.position === 0 ? t('subtitleStyle.bottom') : `+${subStyle.position}%`}
                onMinus={() => changeStyle({ position: clampPosition(subStyle.position - 5) })}
                onPlus={() => changeStyle({ position: clampPosition(subStyle.position + 5) })}
              />
              {!casting && <Stepper
                label={t('subtitleStyle.sync')}
                hint={t('subtitleStyle.syncHint')}
                value={delayText(subDelay, t)}
                onMinus={() => changeDelay(stepDelay(subDelay, -1))}
                onPlus={() => changeDelay(stepDelay(subDelay, 1))}
                onReset={subDelay !== 0 ? () => changeDelay(0) : undefined}
              />}
              {episode && (
                <>
                  <Text style={[styles.label, { marginTop: 16, marginBottom: 4 }]}>{t('report.kind.intro')} · {t('report.kind.credits')}</Text>
                  <Choice
                    label={t('report.title')}
                    selected={false}
                    onPress={() => {
                      setMenu(false);
                      reportProblem();
                    }}
                  />
                </>
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

/** How long the cast remote takes to slide up or down. */
const REMOTE_SLIDE_MS = 360;

function CastRemotePanel({ rise, title, subtitle, device, artwork, position, duration, playing, starting, preparing, volume, muted, insets, onSeek, onTogglePlay, onOpenTracks, onStop, onClose, onVolume, onToggleMute }: {
  /** Opened from the cast bar: the screen itself slides up, and down again when closed. */
  rise: boolean;
  title: string;
  subtitle: string | null;
  device: string | null;
  artwork: string | null;
  position: number;
  duration: number;
  playing: boolean;
  /** The TV is being given the title: shown instead of play/pause. */
  starting: boolean;
  /** The server reads a large file once before the TV can have it. */
  preparing: boolean;
  volume: number;
  muted: boolean;
  insets: { top: number; bottom: number; left: number; right: number };
  onSeek: (time: number) => void;
  onTogglePlay: () => void;
  onOpenTracks: () => void;
  onStop: () => void;
  /** Leaves the remote; casting goes on (the TV saves where it is itself). */
  onClose: () => void;
  onVolume: (volume: number) => void;
  onToggleMute: () => void;
}) {
  const { t } = useSession();
  // The remote slides down out of view before the screen closes (back to the cast bar): soft, slow
  // enough to follow. Opened from the bar, the whole screen slides up and back down itself.
  const [height, setHeight] = useState(800);
  const drop = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    if (rise) return onClose();
    Animated.timing(drop, { toValue: height, duration: REMOTE_SLIDE_MS, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => onClose());
  };
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const action = { minWidth: 76, minHeight: 60, alignItems: 'center' as const, justifyContent: 'center' as const, gap: 4, paddingHorizontal: 8, borderRadius: radius.md };
  return (
    <Animated.View onLayout={(e) => setHeight(e.nativeEvent.layout.height)} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 100, elevation: 100, backgroundColor: colors.bg, paddingTop: 12 + insets.top, paddingBottom: 12 + insets.bottom, paddingLeft: 18 + insets.left, paddingRight: 18 + insets.right, transform: [{ translateY: drop }] }}>
      <View style={{ alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
        <IconButton name="chevron-down" label={t('player.closeRemote')} onPress={close} />
        <View style={{ alignItems: 'center', flex: 1 }}>
          <Text style={{ color: colors.faint, fontSize: 11, fontWeight: '700', letterSpacing: 1 }}>{t('player.castRemote').toUpperCase()}</Text>
          <Text style={{ color: colors.ink, fontSize: 15, fontWeight: '700' }} numberOfLines={1}>{device ?? t('player.casting')}</Text>
        </View>
        <IconButton name="cast" label={t('player.stopCasting')} onPress={onStop} />
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'space-evenly', paddingVertical: 12 }}>
        <Artwork path={artwork} size="w780" label={title} style={{ width: 184, height: 276, borderRadius: radius.lg }} />
        <View style={{ alignItems: 'center', gap: 4 }}>
          <Text style={{ color: colors.ink, fontSize: 21, fontWeight: '800', textAlign: 'center' }} numberOfLines={2}>{title}</Text>
          {subtitle ? <Text style={{ color: colors.muted, fontSize: 14 }}>{subtitle}</Text> : null}
          {starting ? (
            <View accessibilityRole="progressbar" accessibilityLabel={preparing ? t('player.castPreparing') : t('player.castLoading')} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, maxWidth: 340 }}>
              <ActivityIndicator color={colors.accent} />
              <Text style={{ color: colors.muted, textAlign: 'center', flexShrink: 1 }}>{preparing ? t('player.castPreparing') : t('player.castLoading')}</Text>
            </View>
          ) : null}
        </View>
        <View style={{ width: '100%', maxWidth: 520, gap: 4 }}>
          <SeekBar position={position} duration={duration} onScrub={() => undefined} onSeek={onSeek} label={t('player.seek')} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: colors.ink, fontSize: 12 }}>{formatClock(position)}</Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>{formatClock(duration)}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 22 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('player.backSeconds', { n: 10 })} onPress={() => onSeek(Math.max(0, position - 10))} style={({ pressed }) => [{ width: 58, height: 58, alignItems: 'center', justifyContent: 'center', borderRadius: 29, backgroundColor: pressed ? colors.raised : 'transparent' }]}>
            <Feather name="rotate-ccw" size={25} color={colors.ink} /><Text style={{ position: 'absolute', color: colors.ink, fontSize: 9, fontWeight: '800' }}>10</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={playing ? t('player.pause') : t('player.play')} onPress={onTogglePlay} style={({ pressed }) => [{ width: 76, height: 76, alignItems: 'center', justifyContent: 'center', borderRadius: 38, backgroundColor: pressed ? colors.raised : colors.ink }]}>
            <Feather name={playing ? 'pause' : 'play'} size={34} color={colors.bg} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t('player.forwardSeconds', { n: 10 })} onPress={() => onSeek(Math.min(duration, position + 10))} style={({ pressed }) => [{ width: 58, height: 58, alignItems: 'center', justifyContent: 'center', borderRadius: 29, backgroundColor: pressed ? colors.raised : 'transparent' }]}>
            <Feather name="rotate-cw" size={25} color={colors.ink} /><Text style={{ position: 'absolute', color: colors.ink, fontSize: 9, fontWeight: '800' }}>10</Text>
          </Pressable>
        </View>
      </View>
      {volumeOpen && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, borderTopColor: colors.line, paddingVertical: 6 }}>
          <IconButton name={muted ? 'volume-x' : 'volume-2'} label={muted ? t('player.unmute') : t('player.volume')} onPress={onToggleMute} />
          <View style={{ flex: 1 }}><SeekBar position={muted ? 0 : volume} duration={1} onScrub={() => undefined} onSeek={onVolume} label={t('player.volume')} /></View>
        </View>
      )}
      <View style={{ flexDirection: 'row', justifyContent: 'space-around', borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 5 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('player.volume')} onPress={() => setVolumeOpen((v) => !v)} style={action}><Feather name={muted ? 'volume-x' : 'volume-2'} size={21} color={colors.ink} /><Text style={{ color: colors.muted, fontSize: 11 }}>{t('player.volume')}</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('player.audioSubtitles')} onPress={onOpenTracks} style={action}><Feather name="message-square" size={21} color={colors.ink} /><Text style={{ color: colors.muted, fontSize: 11 }}>{t('player.audioSubtitles')}</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('player.more')} onPress={() => setMoreOpen(true)} style={action}><Feather name="more-horizontal" size={21} color={colors.ink} /><Text style={{ color: colors.muted, fontSize: 11 }}>{t('player.more')}</Text></Pressable>
      </View>
      <Modal visible={moreOpen} transparent statusBarTranslucent animationType="slide" onRequestClose={() => setMoreOpen(false)}>
        <Pressable onPress={() => setMoreOpen(false)} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' }}>
          <Pressable onPress={() => undefined} style={{ backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: 22, paddingBottom: 24 + insets.bottom, gap: 12 }}>
            <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '700' }}>{t('player.more')}</Text>
            <Text style={{ color: colors.muted }}>{device ? t('player.castingTo', { device }) : t('player.casting')}</Text>
            <Pressable accessibilityRole="button" onPress={() => { setMoreOpen(false); onStop(); }} style={{ minHeight: 52, justifyContent: 'center', borderRadius: radius.md, backgroundColor: colors.danger, paddingHorizontal: 16 }}>
              <Text style={{ color: colors.ink, fontWeight: '700', textAlign: 'center' }}>{t('player.stopCasting')}</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </Animated.View>
  );
}

type AudioTrack = PlaybackAnswer['file']['audioTracks'][number];
type Translate = ReturnType<typeof useSession>['t'];

function audioLabel(a: AudioTrack, t: Translate): string {
  return [a.title || a.languageName || a.language || `#${a.index}`, a.channels ? (a.channels === 6 ? '5.1' : a.channels === 8 ? '7.1' : a.channels === 2 ? 'Stereo' : t('player.channels', { n: a.channels })) : null, a.codec?.toUpperCase()].filter(Boolean).join(' · ');
}

function subtitleLabel(s: SubtitleOption): string {
  return [s.languageName || s.label, s.title && s.title !== s.languageName ? s.title : null, s.forced ? 'Forced' : null].filter(Boolean).join(' · ');
}

function skipLabel(kind: 'recap' | 'intro' | 'credits', t: Translate): string {
  return kind === 'recap' ? t('player.skipRecap') : kind === 'intro' ? t('player.skipIntro') : t('player.skipCredits');
}

function IconButton({ name, label, onPress, size = 24 }: { name: React.ComponentProps<typeof Feather>['name']; label: string; onPress: () => void; size?: number }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={12} style={({ pressed }) => ({ padding: 6, opacity: pressed ? 0.6 : 1 })}>
      <Feather name={name} size={size} color="#fff" />
    </Pressable>
  );
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 8, borderRadius: radius.sm, backgroundColor: selected ? colors.raised : 'transparent' }}
    >
      <Feather name="check" size={16} color={selected ? colors.accent : 'transparent'} />
      <Text style={{ color: colors.ink, flex: 1 }} numberOfLines={2}>{label}</Text>
    </Pressable>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  return (
    <View style={{ gap: 6, paddingVertical: 4 }}>
      <Text style={{ color: colors.muted, fontSize: 13 }}>{label}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', backgroundColor: colors.raised, borderRadius: radius.sm, padding: 2 }}>
        {options.map(([v, text]) => (
          <Pressable
            key={v}
            accessibilityRole="radio"
            accessibilityState={{ selected: v === value }}
            onPress={() => onChange(v)}
            style={{ flex: 1, paddingVertical: 8, borderRadius: radius.sm, alignItems: 'center', backgroundColor: v === value ? colors.accent : 'transparent' }}
          >
            <Text style={{ color: v === value ? colors.accentInk : colors.ink, fontSize: 13 }} numberOfLines={1}>{text}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Stepper({ label, value, hint, onMinus, onPlus, onReset }: { label: string; value: string; hint?: string; onMinus: () => void; onPlus: () => void; onReset?: () => void }) {
  return (
    <View style={{ gap: 6, paddingVertical: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ color: colors.muted, fontSize: 13 }}>{label}</Text>
        {hint ? <Text style={{ color: colors.muted, fontSize: 12 }}>{hint}</Text> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <IconButton name="minus" label={`${label} −`} onPress={onMinus} size={20} />
        <Text style={{ color: colors.ink, flex: 1, textAlign: 'center' }} accessibilityLiveRegion="polite">{value}</Text>
        <IconButton name="plus" label={`${label} +`} onPress={onPlus} size={20} />
        {onReset ? <IconButton name="rotate-ccw" label={`${label}: 0`} onPress={onReset} size={18} /> : null}
      </View>
    </View>
  );
}

/** The value of a line of the TV player's Style tab, as shown next to its name (OK moves it on). */
function styleValueLabel(style: SubtitleStyle, line: (typeof STYLE_LINES)[number], t: ReturnType<typeof useSession>['t']): string {
  if (line === 'size') return { small: 'S', medium: 'M', large: 'L', xlarge: 'XL' }[style.size];
  if (line === 'color') return t(`subtitleStyle.${style.color}`);
  if (line === 'background') return t(`subtitleStyle.${{ none: 'none', translucent: 'dimmed', solid: 'solid' }[style.background] as 'none' | 'dimmed' | 'solid'}`);
  if (line === 'edge') return t(`subtitleStyle.${style.edge}`);
  return style.position === 0 ? '0' : `+${style.position} %`;
}

/** "In sync", or the correction ("+1.5 s"). */
function delayText(delay: number, t: Translate): string {
  return delay === 0 ? t('subtitleStyle.inSync') : `${delay > 0 ? '+' : ''}${delay.toFixed(1)} s`;
}
