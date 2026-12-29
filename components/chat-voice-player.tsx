import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useIsFocused } from "expo-router";

import { AppIcon, useStuTorPalette } from "@/components/stutor-ui";
import { chatVisualTokens } from "@/lib/chat-visual-utils";
import {
  clampVoicePosition,
  cycleVoicePlaybackSpeed,
  createIllustrativeVoiceWaveform,
  formatVoiceTime,
  isValidVoiceDuration,
  normalizeVoiceWaveform,
  seekPositionForVoiceTimeline,
  seekVoicePlayer,
  voiceWaveformBarHeight,
  voicePlaybackRegistry,
  type VoicePlaybackRegistration,
  type VoicePlaybackSpeed,
} from "@/lib/voice-playback";
import {
  VOICE_WAVEFORM_DISPLAY_HEIGHT,
  VOICE_WAVEFORM_DISPLAY_MIN_HEIGHT,
  VOICE_WAVEFORM_DISPLAY_SAMPLES,
  prepareVoiceWaveformForDisplay,
  voiceWaveformDisplayCount,
} from "@/lib/voice-waveform";

type VoiceAttachment = {
  kind: "voice";
  name: string;
  uri?: string;
  storagePath?: string;
  mimeType?: string;
  durationSeconds?: number;
  waveform?: readonly number[];
};

type ChatVoicePlayerProps = {
  attachment: VoiceAttachment;
  mine: boolean;
  scopeKey: string;
  messageId: string;
  isOnline?: boolean;
  loading?: boolean;
  unavailable?: boolean;
  onRetry?: () => void;
  onPressWithDoubleTap?: (singleTap: () => void) => void;
  onPressStart?: () => void;
  onMessageLongPress?: () => void;
  longPressDelayMs?: number;
  autoplayWhenReady?: boolean;
  compact?: boolean;
  onPlaybackStop?: () => void;
};

type PlayerWithRate = {
  play: () => void;
  pause: () => void;
  seekTo: (seconds: number) => Promise<void> | void;
  setPlaybackRate?: (rate: number, pitchCorrectionQuality?: "low" | "medium" | "high") => void;
  playbackRate?: number;
};

function setRate(player: PlayerWithRate, rate: VoicePlaybackSpeed): boolean {
  if (typeof player.setPlaybackRate === "function") {
    try {
      player.setPlaybackRate(rate, "high");
      return true;
    } catch {
      // Older native binaries may expose only the playbackRate property.
    }
  }
  try {
    if (!("playbackRate" in player)) return false;
    player.playbackRate = rate;
    return true;
  } catch {
    return false;
  }
}

const VoiceWaveform = memo(function VoiceWaveform({ samples, progress, activeColor, inactiveColor }: { samples: number[] | undefined; progress: number; activeColor: string; inactiveColor: string }) {
  const [railWidth, setRailWidth] = useState(0);
  const displayCount = railWidth > 0 ? voiceWaveformDisplayCount(railWidth) : VOICE_WAVEFORM_DISPLAY_SAMPLES;
  const displaySamples = useMemo(() => samples ? (prepareVoiceWaveformForDisplay(samples, displayCount) || []) : createIllustrativeVoiceWaveform(displayCount), [displayCount, samples]);
  const bars = useMemo(() => displaySamples.map((sample, index) => ({ index, sample, height: voiceWaveformBarHeight(sample, VOICE_WAVEFORM_DISPLAY_HEIGHT, VOICE_WAVEFORM_DISPLAY_MIN_HEIGHT) })), [displaySamples]);
  const accessibilityLabel = samples
    ? "Audio waveform from recorded envelope samples"
    : "Illustrative waveform shape; waveform data is unavailable and this shape is not decoded sound";
  return <View style={styles.waveform} onLayout={(event) => setRailWidth(event.nativeEvent.layout.width)} accessibilityLabel={accessibilityLabel}>{bars.map(({ index, sample, height }) => {
    const isActive = index / Math.max(1, displaySamples.length - 1) <= progress;
    return <View key={`${index}-${sample}`} style={[styles.waveformBar, { height, backgroundColor: isActive ? activeColor : inactiveColor }]} />;
  })}</View>;
});

export const ChatVoicePlayer = memo(function ChatVoicePlayer(props: ChatVoicePlayerProps) {
  const palette = useStuTorPalette();
  const [requested, setRequested] = useState(false);
  const [initialSpeed, setInitialSpeed] = useState<VoicePlaybackSpeed>(1);
  if (requested || (props.autoplayWhenReady && props.attachment.uri)) return <LoadedChatVoicePlayer {...props} initialSpeed={initialSpeed} autoplayOnLoad />;
  const { attachment, mine, messageId, isOnline = true, loading = false, unavailable = false, onRetry, onPressWithDoubleTap, onPressStart, longPressDelayMs = 1000 } = props;
  const foreground = mine ? "#FFFFFF" : palette.text;
  const muted = mine ? "#FFFFFFBB" : palette.muted;
  const hasError = unavailable || (!isOnline && !attachment.uri);
  const open = () => {
    if (loading) return;
    if (hasError || !attachment.uri) { onRetry?.(); return; }
    setRequested(true);
  };
  return <View testID={`chat-voice-player-${messageId}`} style={[styles.container, props.compact && styles.containerCompact, { backgroundColor: mine ? "#FFFFFF2B" : chatVisualTokens(palette).incomingAttachment, borderColor: palette.accent }]}>
    <Pressable onPressIn={onPressStart} onLongPress={props.onMessageLongPress} delayLongPress={longPressDelayMs} onPress={() => onPressWithDoubleTap ? onPressWithDoubleTap(open) : open()} disabled={loading} accessibilityRole="button" accessibilityLabel={hasError ? "Retry loading voice message" : "Play voice message"} accessibilityHint="Audio loads only when you choose to play this message" style={[styles.playButton, props.compact && styles.playButtonCompact, { backgroundColor: mine ? "#FFFFFF2B" : palette.card }]}>
      {loading ? <ActivityIndicator color={palette.accent} size="small" /> : <AppIcon name={hasError ? "refresh" : "play-arrow"} color={foreground} size={28} />}
    </Pressable>
    <View style={styles.content}>
      <View style={styles.topRow}><Text style={[styles.title, { color: foreground }]} accessibilityLabel="Voice message remaining time">{formatVoiceTime(Math.ceil(Math.max(0, attachment.durationSeconds || 0)))}</Text><Pressable style={[styles.speedButton, { borderColor: palette.border }]} onPress={() => setInitialSpeed(cycleVoicePlaybackSpeed(initialSpeed))} accessibilityRole="button" accessibilityLabel={`Playback speed ${initialSpeed} times. Tap to change speed`}><Text style={[styles.speedText, { color: muted }]}>{initialSpeed}x</Text></Pressable></View>
      <View style={styles.timelineTouchTarget} accessibilityLabel="Voice message waveform"><VoiceWaveform samples={normalizeVoiceWaveform(attachment.waveform)} progress={0} activeColor={foreground} inactiveColor={mine ? "#FFFFFF70" : palette.border} /><View pointerEvents="none" style={[styles.thumb, { left: "0%", backgroundColor: mine ? "#FFFFFF" : palette.accent, borderColor: mine ? "#FFFFFF2B" : chatVisualTokens(palette).incomingAttachment }]} /></View>
    </View>
  </View>;
});

const LoadedChatVoicePlayer = memo(function LoadedChatVoicePlayer({ attachment, mine, scopeKey, messageId, isOnline = true, loading = false, unavailable = false, onRetry, onPressWithDoubleTap, onPressStart, onMessageLongPress, onPlaybackStop, compact = false, longPressDelayMs = 1000, initialSpeed = 1, autoplayOnLoad = false }: ChatVoicePlayerProps & { initialSpeed?: VoicePlaybackSpeed; autoplayOnLoad?: boolean }) {
  const palette = useStuTorPalette();
  const isFocused = useIsFocused();
  const visual = chatVisualTokens(palette);
  const player = useAudioPlayer(attachment.uri || null, { updateInterval: 250 }) as unknown as PlayerWithRate;
  const status = useAudioPlayerStatus(player as never);
  const [timelineWidth, setTimelineWidth] = useState(1);
  const [speed, setSpeed] = useState<VoicePlaybackSpeed>(initialSpeed);
  const [seekPreview, setSeekPreview] = useState<number>();
  const [playbackNotice, setPlaybackNotice] = useState<string>();
  const autostartHandled = useRef(false);
  const registrationRef = useRef<VoicePlaybackRegistration | undefined>(undefined);
  const waveform = normalizeVoiceWaveform(attachment.waveform);
  const foreground = mine ? "#FFFFFF" : palette.text;
  const muted = mine ? "#FFFFFFBB" : palette.muted;
  const surface = mine ? "#FFFFFF2B" : visual.incomingAttachment;
  const actualDuration = Number.isFinite(status.duration) && status.duration > 0 ? status.duration : 0;
  const displayDuration = actualDuration || (Number.isFinite(attachment.durationSeconds) ? Math.max(0, attachment.durationSeconds || 0) : 0);
  const durationLoaded = isValidVoiceDuration(actualDuration, Boolean(status.isLoaded));
  const position = displayDuration > 0 ? clampVoicePosition(seekPreview ?? status.currentTime ?? 0, displayDuration) : 0;
  const progress = durationLoaded ? clampVoicePosition(position, actualDuration) / actualDuration : 0;
  const hasError = Boolean(status.error) || unavailable || (!isOnline && !attachment.uri);
  const isLoading = loading || (!attachment.uri && Boolean(attachment.storagePath) && !unavailable);

  useEffect(() => {
    const registration = voicePlaybackRegistry.register(scopeKey, messageId, player);
    registrationRef.current = registration;
    return () => {
      registration.release();
      if (registrationRef.current === registration) registrationRef.current = undefined;
    };
  }, [messageId, player, scopeKey]);

  useEffect(() => {
    if (!setRate(player, speed)) setPlaybackNotice("Playback speed is unavailable in this app build.");
  }, [player, speed]);

  useEffect(() => {
    if (!autoplayOnLoad || autostartHandled.current || !status.isLoaded || loading || hasError) return;
    if (!isFocused || AppState.currentState !== "active") { autostartHandled.current = true; return; }
    autostartHandled.current = true;
    registrationRef.current?.activate();
    try { player.play(); } catch { registrationRef.current?.pause(); setPlaybackNotice("Could not start audio. Tap to try again."); }
  }, [autoplayOnLoad, hasError, isFocused, loading, player, status.isLoaded]);

  useEffect(() => {
    if (!isFocused) { autostartHandled.current = true; registrationRef.current?.pause(); }
  }, [isFocused]);

  useEffect(() => {
    if (status.didJustFinish) { registrationRef.current?.pause(); onPlaybackStop?.(); }
  }, [onPlaybackStop, status.didJustFinish]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") { autostartHandled.current = true; registrationRef.current?.pause(); }
    });
    return () => subscription.remove();
  }, []);

  const seekToPosition = (x: number) => {
    const target = seekPositionForVoiceTimeline(x, timelineWidth, actualDuration, durationLoaded);
    if (target === undefined) return;
    void seekVoicePlayer(player, target, actualDuration, durationLoaded).catch(() => setPlaybackNotice("Seeking is unavailable for this recording. Try loading it again."));
  };
  const adjustPosition = (delta: number) => {
    if (!durationLoaded) return;
    void seekVoicePlayer(player, clampVoicePosition((status.currentTime || 0) + delta, actualDuration), actualDuration, true).catch(() => undefined);
  };
  const seekGesture = useMemo(() => Gesture.Simultaneous(
    Gesture.Native().disallowInterruption(true),
    Gesture.Pan()
      .runOnJS(true)
      .minDistance(0)
      .onBegin((event) => setSeekPreview(seekPositionForVoiceTimeline(event.x, timelineWidth, actualDuration, durationLoaded)))
      .onUpdate((event) => setSeekPreview(seekPositionForVoiceTimeline(event.x, timelineWidth, actualDuration, durationLoaded)))
      .onEnd((event) => { seekToPosition(event.x); setSeekPreview(undefined); })
      .onFinalize(() => setSeekPreview(undefined)),
  ), [actualDuration, durationLoaded, player, timelineWidth]);

  const togglePlayback = () => {
    if (isLoading) return;
    if (status.playing) {
      registrationRef.current?.pause();
      onPlaybackStop?.();
      return;
    }
    if (hasError || !attachment.uri) {
      onRetry?.();
      return;
    }
    if (durationLoaded && (status.currentTime || 0) >= actualDuration - 0.05) {
      void seekVoicePlayer(player, 0, actualDuration, true).catch(() => undefined);
    }
    registrationRef.current?.activate();
    try {
      player.play();
    } catch {
      registrationRef.current?.pause();
      onRetry?.();
    }
  };

  const toggleSpeed = () => {
    const next = cycleVoicePlaybackSpeed(speed);
    if (setRate(player, next)) { setSpeed(next); setPlaybackNotice(undefined); }
    else setPlaybackNotice("Playback speed is unavailable in this app build.");
  };
  const accessibilityAction = ({ nativeEvent }: { nativeEvent: { actionName: string } }) => {
    if (nativeEvent.actionName === "increment") adjustPosition(5);
    if (nativeEvent.actionName === "decrement") adjustPosition(-5);
  };
  const retryLabel = !isOnline && !attachment.uri ? "Reconnect to load voice message" : "Retry loading voice message";

  return <View style={[styles.container, compact && styles.containerCompact, { backgroundColor: surface, borderColor: palette.accent }]} testID={`chat-voice-player-${messageId}`}>
    <Pressable onPressIn={onPressStart} onLongPress={onMessageLongPress} delayLongPress={longPressDelayMs} disabled={isLoading} onPress={() => onPressWithDoubleTap ? onPressWithDoubleTap(togglePlayback) : togglePlayback()} style={[styles.playButton, compact && styles.playButtonCompact, { backgroundColor: mine ? "#FFFFFF2B" : palette.card, opacity: isLoading ? 0.58 : 1 }]} accessibilityRole="button" accessibilityLabel={status.playing ? "Pause voice message" : "Play voice message"} accessibilityHint="Plays only after you activate this voice message">
      {isLoading ? <ActivityIndicator size="small" color={palette.accent} /> : <AppIcon name={status.playing ? "pause" : "play-arrow"} color={foreground} size={28} />}
    </Pressable>
    <View style={styles.content}>
      <View style={styles.topRow}>
        <Text style={[styles.title, { color: foreground }]} accessibilityLabel="Voice message remaining time">{formatVoiceTime(Math.ceil(Math.max(0, displayDuration - position)))}</Text>
        <Pressable onPress={toggleSpeed} style={[styles.speedButton, { borderColor: mine ? "#FFFFFF66" : palette.border }]} accessibilityRole="button" accessibilityLabel={`Playback speed ${speed} times. Tap to change speed`} accessibilityHint="Cycles between 1, 1.5, and 2 times speed">
          <Text style={[styles.speedText, { color: muted }]}>{speed}x</Text>
        </Pressable>
      </View>
      <GestureDetector gesture={seekGesture}>
        <View
          onLayout={(event) => setTimelineWidth(Math.max(1, event.nativeEvent.layout.width))}
          style={[styles.timelineTouchTarget, compact && styles.timelineTouchTargetCompact]}
          accessibilityRole="adjustable"
          accessibilityLabel="Voice message timeline"
          accessibilityHint="Swipe or tap to seek. Use increment and decrement to move five seconds."
          accessibilityValue={{ min: 0, max: displayDuration, now: position, text: `${formatVoiceTime(position)} of ${formatVoiceTime(displayDuration)}` }}
          accessibilityActions={[{ name: "increment", label: "Seek forward five seconds" }, { name: "decrement", label: "Seek backward five seconds" }]}
          onAccessibilityAction={accessibilityAction}
        >
          <VoiceWaveform samples={waveform} progress={progress} activeColor={mine ? "#FFFFFF" : palette.accent} inactiveColor={mine ? "#FFFFFF70" : palette.border} />
          {durationLoaded ? <View pointerEvents="none" style={[styles.progressOverlay, { width: `${progress * 100}%`, backgroundColor: mine ? "#FFFFFF18" : palette.accent + "18" }]} /> : null}
          <View pointerEvents="none" style={[styles.thumb, { left: `${progress * 100}%`, backgroundColor: mine ? "#FFFFFF" : palette.accent, borderColor: surface }]} />
        </View>
      </GestureDetector>
      {playbackNotice ? <Text style={[styles.errorText, { color: muted }]}>{playbackNotice}</Text> : null}
      {hasError ? <View style={styles.retryRow}><Text numberOfLines={2} style={[styles.errorText, { color: muted }]}>{!isOnline && !attachment.uri ? "Go online to load this voice message." : "This voice message could not be loaded."}</Text>{onRetry ? <Pressable onPress={onRetry} disabled={!isOnline && !attachment.storagePath} style={[styles.retryButton, { borderColor: mine ? "#FFFFFF88" : palette.accent, opacity: !isOnline && !attachment.storagePath ? 0.5 : 1 }]} accessibilityRole="button" accessibilityLabel={retryLabel}><AppIcon name="refresh" color={mine ? "#FFFFFF" : palette.accent} size={14} /><Text style={[styles.retryText, { color: mine ? "#FFFFFF" : palette.accent }]}>Retry</Text></Pressable> : null}</View> : null}
    </View>
  </View>;
}, (previous, next) => previous.attachment === next.attachment
  && previous.mine === next.mine
  && previous.scopeKey === next.scopeKey
  && previous.messageId === next.messageId
  && previous.isOnline === next.isOnline
  && previous.loading === next.loading
  && previous.unavailable === next.unavailable
  && previous.onPressWithDoubleTap === next.onPressWithDoubleTap
  && previous.onPressStart === next.onPressStart
  && previous.longPressDelayMs === next.longPressDelayMs
  && previous.autoplayWhenReady === next.autoplayWhenReady
  && previous.compact === next.compact
  && previous.onPlaybackStop === next.onPlaybackStop
  && previous.onMessageLongPress === next.onMessageLongPress);

const styles = StyleSheet.create({
  container: { width: "100%", maxWidth: "100%", minWidth: 0, minHeight: 84, borderRadius: 15, padding: 10, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1.5 },
  containerCompact: { minHeight: 62, borderRadius: 12, padding: 6, gap: 6, borderWidth: 1 },
  playButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  playButtonCompact: { width: 34, height: 34, borderRadius: 17 },
  content: { flex: 1, minWidth: 0, gap: 5 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  title: { flex: 1, minWidth: 0, fontSize: 12, fontWeight: "900" },
  speedButton: { minWidth: 36, minHeight: 24, paddingHorizontal: 7, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  speedText: { fontSize: 10, fontWeight: "900" },
  timelineTouchTarget: { width: "100%", minWidth: 0, height: 40, justifyContent: "center", position: "relative", paddingVertical: 6 },
  timelineTouchTargetCompact: { height: 28, paddingVertical: 3 },
  neutralRail: { height: 5, borderRadius: 3, backgroundColor: "#FFFFFF42", width: "100%" },
  waveform: { height: VOICE_WAVEFORM_DISPLAY_HEIGHT, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 1, width: "100%" },
  waveformBar: { flex: 1, minWidth: 1, maxWidth: 4, borderRadius: 3 },
  progressOverlay: { position: "absolute", left: 0, top: 6, bottom: 6, borderRadius: 3 },
  thumb: { position: "absolute", top: "50%", width: 16, height: 16, borderRadius: 8, marginLeft: -8, marginTop: -8, borderWidth: 2 },
  metaRow: { minHeight: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  meta: { fontSize: 10, fontWeight: "800" },
  retryRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  errorText: { flex: 1, minWidth: 0, fontSize: 10, lineHeight: 14, fontWeight: "700" },
  retryButton: { minHeight: 28, paddingHorizontal: 9, borderRadius: 9, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 4 },
  retryText: { fontSize: 10, fontWeight: "900" },
});
