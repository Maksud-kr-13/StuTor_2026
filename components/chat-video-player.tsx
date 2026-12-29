import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { VideoView, type VideoPlayer } from "expo-video";
import { AppIcon } from "./stutor-ui";

const PLAYBACK_RATES = [1, 1.25, 1.5, 2, 0.5] as const;

function clampFraction(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function formatTime(seconds: number): string {
  const safeSeconds = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(safeSeconds / 60)}:${String(safeSeconds % 60).padStart(2, "0")}`;
}

export const ChatVideoPlayer = memo(function ChatVideoPlayer({ player, style }: {
  player: VideoPlayer;
  style?: StyleProp<ViewStyle>;
}) {
  const [playing, setPlaying] = useState(player.playing);
  const [muted, setMuted] = useState(player.muted);
  const [playbackRate, setPlaybackRate] = useState(player.playbackRate || 1);
  const [duration, setDuration] = useState(Number.isFinite(player.duration) ? player.duration : 0);
  const [currentTime, setCurrentTime] = useState(Number.isFinite(player.currentTime) ? player.currentTime : 0);
  const [trackWidth, setTrackWidth] = useState(0);
  const [dragFraction, setDragFraction] = useState<number | null>(null);
  const playIconOpacity = useRef(new Animated.Value(0)).current;
  const durationRef = useRef(duration);
  const trackWidthRef = useRef(trackWidth);

  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

  useEffect(() => {
    trackWidthRef.current = trackWidth;
  }, [trackWidth]);

  useEffect(() => {
    player.timeUpdateEventInterval = 0.25;
    const onTimeUpdate = player.addListener("timeUpdate", (event) => {
      setCurrentTime(event.currentTime);
      const nextDuration = Number.isFinite(player.duration) ? player.duration : 0;
      setDuration(nextDuration);
    });
    const onPlayingChange = player.addListener("playingChange", (event) => {
      setPlaying(event.isPlaying);
      if (event.isPlaying) {
        playIconOpacity.stopAnimation();
        playIconOpacity.setValue(1);
        Animated.timing(playIconOpacity, { toValue: 0, duration: 700, useNativeDriver: true }).start();
      } else {
        playIconOpacity.stopAnimation();
        playIconOpacity.setValue(0);
      }
    });
    const onStatusChange = player.addListener("statusChange", () => {
      const nextDuration = Number.isFinite(player.duration) ? player.duration : 0;
      setDuration(nextDuration);
      setCurrentTime(Number.isFinite(player.currentTime) ? player.currentTime : 0);
    });
    return () => {
      onTimeUpdate.remove();
      onPlayingChange.remove();
      onStatusChange.remove();
      player.timeUpdateEventInterval = 0;
      playIconOpacity.stopAnimation();
    };
  }, [playIconOpacity, player]);

  const updateDragFromX = (x: number) => {
    const width = trackWidthRef.current;
    if (!width || !durationRef.current) return;
    setDragFraction(clampFraction(x / width));
  };

  const seekResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (event) => updateDragFromX(event.nativeEvent.locationX),
    onPanResponderMove: (event) => updateDragFromX(event.nativeEvent.locationX),
    onPanResponderRelease: (event) => {
      const width = trackWidthRef.current;
      const length = durationRef.current;
      if (width > 0 && length > 0) player.currentTime = clampFraction(event.nativeEvent.locationX / width) * length;
      setDragFraction(null);
    },
    onPanResponderTerminate: () => setDragFraction(null),
  }), [player]);

  const progress = dragFraction ?? (duration > 0 ? clampFraction(currentTime / duration) : 0);
  const togglePlayback = () => {
    if (player.playing) player.pause();
    else player.play();
  };
  const toggleMuted = () => {
    const nextMuted = !player.muted;
    player.muted = nextMuted;
    setMuted(nextMuted);
  };
  const cyclePlaybackRate = () => {
    const currentIndex = PLAYBACK_RATES.findIndex((rate) => Math.abs(rate - player.playbackRate) < 0.01);
    const nextRate = PLAYBACK_RATES[(currentIndex + 1) % PLAYBACK_RATES.length];
    player.playbackRate = nextRate;
    setPlaybackRate(nextRate);
  };

  return (
    <View style={[styles.stage, style]}>
      <VideoView player={player} nativeControls={false} contentFit="contain" style={styles.video} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? "Pause video" : "Play video"}
        onPress={togglePlayback}
        style={styles.centerButton}
      >
        {!playing ? <View pointerEvents="none" style={styles.centerBadge}><AppIcon name="play-arrow" color="#FFFFFF" size={46} /></View> : null}
      </Pressable>
      <Animated.View pointerEvents="none" style={[styles.playFeedback, { opacity: playIconOpacity }]}>
        <View style={styles.centerBadge}><AppIcon name={playing ? "play-arrow" : "pause"} color="#FFFFFF" size={46} /></View>
      </Animated.View>
      <View style={styles.controls}>
        <View style={styles.timelineRow}>
          <Text style={styles.time}>{formatTime(dragFraction === null ? currentTime : dragFraction * duration)}</Text>
          <View
            style={styles.seekTouchArea}
            onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
            {...seekResponder.panHandlers}
            accessibilityRole="adjustable"
            accessibilityLabel="Seek video"
          >
            <View style={styles.track}>
              <View style={[styles.trackProgress, { width: `${progress * 100}%` }]} />
              <View style={[styles.thumb, { left: `${progress * 100}%` }]} />
            </View>
          </View>
          <Text style={styles.time}>{formatTime(duration)}</Text>
        </View>
        <View style={styles.rightTools}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Playback speed ${playbackRate} times. Tap to change speed.`} onPress={cyclePlaybackRate} style={styles.speedButton}>
            <Text style={styles.speedText}>{playbackRate}x</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={muted ? "Unmute video" : "Mute video"} onPress={toggleMuted} style={styles.soundButton}>
            <AppIcon name={muted ? "volume-off" : "volume-up"} color="#FFFFFF" size={20} />
          </Pressable>
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  stage: { position: "relative", width: "100%", height: "100%", minHeight: 0, overflow: "hidden", backgroundColor: "#000000" },
  video: { ...StyleSheet.absoluteFill },
  centerButton: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  centerBadge: { width: 78, height: 78, borderRadius: 39, alignItems: "center", justifyContent: "center", backgroundColor: "#00000088" },
  playFeedback: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  controls: { position: "absolute", left: 12, right: 12, bottom: 10, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, backgroundColor: "#00000099" },
  timelineRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 },
  rightTools: { flexDirection: "row", alignItems: "center", gap: 4 },
  time: { minWidth: 34, color: "#FFFFFF", fontSize: 11, fontVariant: ["tabular-nums"] },
  seekTouchArea: { flex: 1, height: 30, justifyContent: "center" },
  track: { height: 4, borderRadius: 2, backgroundColor: "#FFFFFF66" },
  trackProgress: { height: 4, borderRadius: 2, backgroundColor: "#FFFFFF" },
  thumb: { position: "absolute", top: -4, width: 12, height: 12, borderRadius: 6, marginLeft: -6, backgroundColor: "#FFFFFF" },
  speedButton: { minWidth: 42, height: 34, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
  speedText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800", fontVariant: ["tabular-nums"] },
  soundButton: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
});
