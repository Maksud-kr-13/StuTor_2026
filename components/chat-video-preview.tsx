import { memo, useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useVideoPlayer } from "expo-video";
import { StatusBar } from "expo-status-bar";
import { AppIcon } from "./stutor-ui";
import { ChatVideoPlayer } from "./chat-video-player";
import { isChatVideoAttachment } from "@/lib/chat-attachment-display";

export type PreviewableChatVideo = { name: string; uri?: string; mimeType?: string };

export function isChatVideo(attachment?: { mimeType?: string; name?: string; kind?: string }): boolean {
  return isChatVideoAttachment(attachment);
}

export const ChatVideoPreview = memo(function ChatVideoPreview({ attachment, onClose, onDownload }: {
  attachment: PreviewableChatVideo;
  onClose: () => void;
  onDownload: () => void;
}) {
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <SafeAreaView style={styles.surface}>
        <StatusBar style="light" />
        <View style={styles.toolbar}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close video preview" onPress={onClose} style={styles.action}>
            <AppIcon name="close" color="#FFFFFF" size={24} />
          </Pressable>
          <Text numberOfLines={1} style={styles.name}>{attachment.name || "Video preview"}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Download video" onPress={onDownload} style={styles.action}>
            <AppIcon name="download" color="#FFFFFF" size={24} />
          </Pressable>
        </View>
        {attachment.uri ? <PausedVideo uri={attachment.uri} /> : (
          <View style={styles.message}>
            <AppIcon name="videocam-off" size={38} color="#AFBAD4" />
            <Text style={styles.heading}>Video unavailable on this device</Text>
            <Text style={styles.detail}>Reconnect to load this attachment. Selecting or opening it does not send a message.</Text>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
});

const PausedVideo = memo(function PausedVideo({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = false;
    instance.pause();
  });
  const [status, setStatus] = useState(player.status);
  useEffect(() => {
    setStatus(player.status);
    const listener = player.addListener("statusChange", (event) => setStatus(event.status));
    return () => {
      listener.remove();
      try { player.pause(); } catch { /* the native player may already be released */ }
    };
  }, [player]);
  return (
    <View style={styles.playerStage}>
      <ChatVideoPlayer player={player} style={styles.player} />
      {status === "loading" ? <View pointerEvents="none" style={styles.loading}><ActivityIndicator color="#FFFFFF" /></View> : null}
      {status === "error" ? <View style={styles.message}>
        <AppIcon name="videocam-off" size={38} color="#AFBAD4" />
        <Text style={styles.heading}>This video cannot be played here</Text>
        <Text style={styles.detail}>Download it or try a supported MP4. Video formats and codecs vary between devices.</Text>
      </View> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  surface: { flex: 1, backgroundColor: "#070D1B" },
  toolbar: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10 },
  action: { width: 44, height: 44, justifyContent: "center", alignItems: "center" },
  name: { flex: 1, minWidth: 0, color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  playerStage: { flex: 1, width: "100%", minHeight: 0, maxWidth: "100%", position: "relative" },
  player: { flex: 1, width: "100%", height: "100%", maxWidth: "100%" },
  loading: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  message: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24, backgroundColor: "#070D1B" },
  heading: { color: "#FFFFFF", textAlign: "center", fontSize: 18, fontWeight: "800" },
  detail: { color: "#AFBAD4", textAlign: "center", fontSize: 13, lineHeight: 19, maxWidth: 420 },
});
