import { Image as ExpoImage } from "expo-image";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useEffect, useMemo, useState, type ComponentProps } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  Platform,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useVideoPlayer } from "expo-video";

import { AppIcon, IconButton, useStuTorPalette } from "@/components/stutor-ui";
import { ChatVideoThumbnail } from "@/components/chat-video-thumbnail";
import { ChatVideoPlayer } from "@/components/chat-video-player";
import { ChatVoicePlayer } from "@/components/chat-voice-player";
import { resolveChatAttachment } from "@/lib/chat-attachment-resolver";
import { chatAttachmentMimeType, isChatVideoAttachment } from "@/lib/chat-attachment-display";
import {
  splitSharedChatContent,
  type ChatMessageWithAttachment,
} from "@/lib/chat-shared-content";
import type { ChatMessage } from "@/lib/stutor-state";

export function ChatSharedMediaBrowser({
  visible,
  title,
  subtitle,
  messages,
  voicePlaybackScope,
  onClose,
  onOpenMessage,
  onDeleteMessage,
}: {
  visible: boolean;
  title: string;
  subtitle: string;
  messages: ChatMessage[];
  voicePlaybackScope: string;
  onClose: () => void;
  onOpenMessage: (message: ChatMessageWithAttachment) => void;
  onDeleteMessage?: (message: ChatMessageWithAttachment) => void;
}) {
  const palette = useStuTorPalette();
  const { width } = useWindowDimensions();
  const [activeTab, setActiveTab] = useState<"media" | "files">("media");
  const [previewIndex, setPreviewIndex] = useState<number>();
  const [previewSeed, setPreviewSeed] = useState<{ messageId: string; uri?: string }>();
  const [activeVoiceId, setActiveVoiceId] = useState<string>();
  const { media, files } = useMemo(() => splitSharedChatContent(messages), [messages]);
  const previewMessage = previewIndex === undefined ? undefined : media[previewIndex];
  const activeItems = activeTab === "media" ? media : files;
  const gridWidth = Math.min(width, 720);
  const tileSize = Math.max(1, (gridWidth - 24 - 6) / 3);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => previewMessage ? setPreviewIndex(undefined) : onClose()}
    >
      <SafeAreaView edges={["top", "right", "bottom", "left"]} style={[styles.screen, { backgroundColor: palette.card }]}>
        {!previewMessage ? (
          <View style={[styles.header, { borderBottomColor: palette.border }]}>
            <IconButton icon="close" label="Close shared media and files" onPress={onClose} />
            <View style={styles.headerCopy}>
              <Text style={[styles.title, { color: palette.text }]}>{title}</Text>
              <Text numberOfLines={1} style={[styles.subtitle, { color: palette.muted }]}>{subtitle}</Text>
            </View>
            <View style={styles.headerSpacer} />
          </View>
        ) : null}

        <View style={styles.body}>
        <View style={[styles.tabs, { borderBottomColor: palette.border }]} accessibilityLabel="Shared content categories">
          <CategoryTab
            label="Media"
            count={media.length}
            selected={activeTab === "media"}
            palette={palette}
            onPress={() => setActiveTab("media")}
          />
          <CategoryTab
            label="Files"
            count={files.length}
            selected={activeTab === "files"}
            palette={palette}
            onPress={() => setActiveTab("files")}
          />
        </View>

        {activeTab === "media" ? (
          <FlatList
            key="shared-media-grid"
            data={activeItems}
            numColumns={3}
            keyExtractor={(message) => message.id}
            contentContainerStyle={[styles.gridContent, { maxWidth: 720 }]}
            columnWrapperStyle={styles.gridRow}
            renderItem={({ item, index }) => (
              <MediaTile
                message={item}
                size={tileSize}
                palette={palette}
                onPress={(uri) => {
                  setPreviewSeed({ messageId: item.id, uri });
                  setPreviewIndex(index);
                }}
              />
            )}
            ListEmptyComponent={<EmptyState icon="collections" label="No media shared in this conversation yet." palette={palette} />}
            showsVerticalScrollIndicator={false}
          />
        ) : (
          <FlatList
            key="shared-files-list"
            data={activeItems}
            keyExtractor={(message) => message.id}
            contentContainerStyle={[styles.fileContent, { maxWidth: 720 }]}
            renderItem={({ item }) => (
              <FileRow
                message={item}
                palette={palette}
                voicePlaybackScope={voicePlaybackScope}
                expanded={activeVoiceId === item.id}
                onExpand={() => setActiveVoiceId(item.id)}
                onCollapse={() => setActiveVoiceId(undefined)}
                onPress={() => onOpenMessage(item)}
                onDeleteMessage={onDeleteMessage}
              />
            )}
            ListEmptyComponent={<EmptyState icon="attach-file" label="No files shared in this conversation yet." palette={palette} />}
            showsVerticalScrollIndicator={false}
          />
        )}
        {previewMessage ? (
          <MediaPreviewOverlay
            items={media}
            index={previewIndex || 0}
            initialUri={previewSeed?.messageId === previewMessage.id ? previewSeed.uri : undefined}
            palette={palette}
            onIndexChange={setPreviewIndex}
            onBack={() => setPreviewIndex(undefined)}
          />
        ) : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

export function ChatInboxMediaViewer({ messages, initialMessageId, initialUri, onClose, onDownload, onForward }: {
  messages: ChatMessage[];
  initialMessageId: string;
  initialUri?: string;
  onClose: () => void;
  onDownload: (attachment: NonNullable<ChatMessage["attachment"]>) => void | Promise<unknown>;
  onForward: (message: ChatMessage) => void;
}) {
  const palette = useStuTorPalette();
  const { media } = useMemo(() => splitSharedChatContent(messages), [messages]);
  const initialIndex = media.findIndex((message) => message.id === initialMessageId);
  const [index, setIndex] = useState(Math.max(0, initialIndex));
  if (initialIndex < 0 || !media.length) return null;

  return (
    <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <SafeAreaView edges={["top", "right", "bottom", "left"]} style={[styles.screen, { backgroundColor: "#05070D" }]}>
        <MediaPreviewOverlay
          items={media}
          index={index}
          initialUri={media[index]?.id === initialMessageId ? initialUri : undefined}
          palette={palette}
          onIndexChange={setIndex}
          onBack={onClose}
          onDownload={(message) => onDownload(message.attachment)}
          onForward={onForward}
          backAccessibilityLabel="Close media preview"
        />
      </SafeAreaView>
    </Modal>
  );
}

function CategoryTab({
  label,
  count,
  selected,
  palette,
  onPress,
}: {
  label: string;
  count: number;
  selected: boolean;
  palette: ReturnType<typeof useStuTorPalette>;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Show ${label.toLowerCase()} (${count})`}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.tab,
        { borderBottomColor: selected ? palette.accent : "transparent", opacity: pressed ? 0.75 : 1 },
      ]}
    >
      <Text style={[styles.tabText, { color: selected ? palette.accent : palette.muted }]}>{label}</Text>
      <Text style={[styles.tabCount, { color: selected ? palette.accent : palette.muted }]}>{count}</Text>
    </Pressable>
  );
}

function MediaTile({
  message,
  size,
  palette,
  onPress,
}: {
  message: ChatMessageWithAttachment;
  size: number;
  palette: ReturnType<typeof useStuTorPalette>;
  onPress: (uri?: string) => void;
}) {
  const [failedUri, setFailedUri] = useState<string | undefined>();
  const [resolvedUri, setResolvedUri] = useState<string | undefined>();
  const attachment = message.attachment;
  const isVideo = isChatVideoAttachment(attachment);
  useEffect(() => {
    if (attachment.uri || attachment.fallbackUri || !attachment.storagePath) return;
    let active = true;
    void resolveChatAttachment(attachment).then((resolved) => {
      if (active) setResolvedUri(resolved.uri || resolved.fallbackUri);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [attachment, message.id]);
  const thumbnailUri = resolvedUri || attachment.fallbackUri || attachment.uri;
  const thumbnailFailed = Boolean(thumbnailUri && failedUri === thumbnailUri);
  const label = isVideo ? "video" : "photo";

  return (
    <Pressable
      onPress={() => onPress(thumbnailUri)}
      accessibilityRole="button"
      accessibilityLabel={`Preview shared ${label}${attachment.name ? `, ${attachment.name}` : ""}`}
      accessibilityHint="Previews inside the shared media browser"
      style={({ pressed }) => [styles.mediaTile, { width: size, height: size, backgroundColor: palette.cardAlt, opacity: pressed ? 0.78 : 1 }]}
    >
      {isVideo ? (
        <ChatVideoThumbnail uri={thumbnailUri} cacheKey={attachment.storagePath || attachment.name} style={styles.thumbnail} fallback={<View style={styles.thumbnailFallback}><AppIcon name="videocam" color={palette.muted} size={28} /></View>} />
      ) : thumbnailUri && !thumbnailFailed ? (
        <ExpoImage
          source={{ uri: thumbnailUri }}
          contentFit="cover"
          transition={120}
          cachePolicy="disk"
          onError={() => {
            setFailedUri(thumbnailUri);
            if (attachment.storagePath) void resolveChatAttachment(attachment).then((resolved) => setResolvedUri(resolved.uri || resolved.fallbackUri)).catch(() => undefined);
          }}
          style={styles.thumbnail}
        />
      ) : (
        <View style={styles.thumbnailFallback}>
          <AppIcon name={isVideo ? "videocam" : "image"} color={palette.muted} size={28} />
        </View>
      )}
      {isVideo ? (
        <View pointerEvents="none" style={styles.videoBadge}>
          <AppIcon name="play-circle-outline" color="#FFFFFF" size={29} />
        </View>
      ) : null}
      {isVideo ? <Text numberOfLines={1} style={styles.videoName}>{attachment.name}</Text> : null}
    </Pressable>
  );
}

function MediaPreviewOverlay({ items, index, initialUri, palette, onIndexChange, onBack, onDownload, onForward, backAccessibilityLabel = "Back to shared media" }: {
  items: ChatMessageWithAttachment[];
  index: number;
  initialUri?: string;
  palette: ReturnType<typeof useStuTorPalette>;
  onIndexChange: (index: number) => void;
  onBack: () => void;
  onDownload?: (message: ChatMessageWithAttachment) => void | Promise<unknown>;
  onForward?: (message: ChatMessageWithAttachment) => void;
  backAccessibilityLabel?: string;
}) {
  const insets = useSafeAreaInsets();
  const [viewportWidth, setViewportWidth] = useState(0);
  const [pagerHeight, setPagerHeight] = useState(0);
  const pageWidth = viewportWidth;
  const [downloading, setDownloading] = useState(false);
  const [downloadFeedback, setDownloadFeedback] = useState("");
  const current = items[index];
  const attachment = current?.attachment;
  const isVideo = isChatVideoAttachment(attachment);
  const downloadCurrent = async () => {
    if (!current || downloading) return;
    setDownloading(true);
    setDownloadFeedback("");
    try {
      if (onDownload) await onDownload(current);
      else await saveSharedMediaToDevice(current);
      setDownloadFeedback(Platform.OS === "web" ? "Download started" : "Choose a location in the save sheet");
    } catch {
      setDownloadFeedback("Could not download this media. Check your connection and try again.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <View
      style={[styles.previewOverlay, { backgroundColor: palette.card }]}
      onLayout={(event) => {
        const nextWidth = Math.round(event.nativeEvent.layout.width);
        if (nextWidth > 0) setViewportWidth((currentWidth) => currentWidth === nextWidth ? currentWidth : nextWidth);
      }}
    >
      <View style={[styles.previewToolbar, { paddingLeft: Math.max(24, insets.left + 20), paddingRight: Math.max(24, insets.right + 20) }]}>
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={backAccessibilityLabel} style={styles.previewBack}>
          <AppIcon name="arrow-back" color="#FFFFFF" size={23} />
        </Pressable>
        <View style={styles.previewTitleCopy}>
          <Text numberOfLines={1} style={styles.previewTitle}>{attachment?.name || (isVideo ? "Video" : "Photo")}</Text>
          <Text style={styles.previewCounter}>{index + 1} / {items.length}</Text>
        </View>
        {onForward ? <Pressable onPress={() => current && onForward(current)} disabled={!current} accessibilityRole="button" accessibilityLabel="Forward this media" style={styles.previewDownload}>
          <AppIcon name="forward" color="#FFFFFF" size={21} />
        </Pressable> : null}
        <Pressable onPress={() => { void downloadCurrent(); }} disabled={downloading} accessibilityRole="button" accessibilityLabel="Download this media to device" style={[styles.previewDownload, downloading && styles.disabledAction]}>
          {downloading ? <ActivityIndicator color="#FFFFFF" size="small" /> : <AppIcon name="download" color="#FFFFFF" size={22} />}
        </Pressable>
      </View>
      {downloadFeedback ? <Text accessibilityRole="alert" style={styles.downloadFeedback}>{downloadFeedback}</Text> : null}
      {pageWidth > 0 && pagerHeight > 0 ? <FlatList
          horizontal
          pagingEnabled
          snapToInterval={pageWidth}
          snapToAlignment="start"
          decelerationRate="fast"
          disableIntervalMomentum
          nestedScrollEnabled
          bounces={false}
          data={items}
          extraData={index}
          initialScrollIndex={index}
          keyExtractor={(item) => item.id}
          getItemLayout={(_, itemIndex) => ({ length: pageWidth, offset: pageWidth * itemIndex, index: itemIndex })}
          renderItem={({ item, index: itemIndex }) => (
            <MediaPreviewSlide message={item} initialUri={itemIndex === index ? initialUri : undefined} active={itemIndex === index} width={pageWidth} height={pagerHeight} palette={palette} />
          )}
          onScroll={(event) => {
            const next = Math.max(0, Math.min(items.length - 1, Math.round(event.nativeEvent.contentOffset.x / pageWidth)));
            if (next !== index) onIndexChange(next);
          }}
          scrollEventThrottle={16}
          onLayout={(event) => {
            const nextHeight = Math.round(event.nativeEvent.layout.height);
            if (nextHeight > 0) setPagerHeight((currentHeight) => currentHeight === nextHeight ? currentHeight : nextHeight);
          }}
          onScrollEndDrag={(event) => {
            const next = Math.max(0, Math.min(items.length - 1, Math.round(event.nativeEvent.contentOffset.x / pageWidth)));
            if (next !== index) onIndexChange(next);
          }}
          onMomentumScrollEnd={(event) => {
            const next = Math.max(0, Math.min(items.length - 1, Math.round(event.nativeEvent.contentOffset.x / pageWidth)));
            if (next !== index) onIndexChange(next);
          }}
          initialNumToRender={1}
          maxToRenderPerBatch={1}
          windowSize={3}
          removeClippedSubviews={false}
          showsHorizontalScrollIndicator={false}
          style={styles.previewPager}
        /> : <View style={styles.previewPager} onLayout={(event) => {
          const nextHeight = Math.round(event.nativeEvent.layout.height);
          if (nextHeight > 0) setPagerHeight((currentHeight) => currentHeight === nextHeight ? currentHeight : nextHeight);
        }} />}
      {current ? <View style={styles.previewFooter}><Text style={styles.previewFooterText}>{current.sender}</Text></View> : null}
    </View>
  );
}

function MediaPreviewSlide({ message, initialUri, active, width, height, palette }: {
  message: ChatMessageWithAttachment;
  initialUri?: string;
  active: boolean;
  width: number;
  height: number;
  palette: ReturnType<typeof useStuTorPalette>;
}) {
  const attachment = message.attachment;
  const fallbackUri = attachment.fallbackUri || attachment.uri;
  const [uri, setUri] = useState<string | undefined>(initialUri || fallbackUri);
  const [failed, setFailed] = useState(false);
  const isVideo = isChatVideoAttachment(attachment);
  useEffect(() => {
    let mounted = true;
    void resolveChatAttachment(attachment).then((resolved) => {
      if (!mounted) return;
      const nextUri = resolved.uri || resolved.fallbackUri || initialUri || fallbackUri;
      if (nextUri) {
        setUri(nextUri);
        setFailed(false);
      } else {
        setFailed(true);
      }
    }).catch(() => { if (mounted && !initialUri && !fallbackUri) setFailed(true); });
    return () => { mounted = false; };
  }, [attachment, fallbackUri, initialUri, message.id]);

  if (!active) {
    const thumbnail = initialUri || uri || attachment.fallbackUri || attachment.uri;
    return <View style={[styles.previewPage, { width, height }]}>
      {thumbnail ? (isVideo ? <ChatVideoThumbnail uri={thumbnail} cacheKey={attachment.storagePath || attachment.name} style={styles.previewImage} fallback={<AppIcon name="videocam" color="#FFFFFF88" size={34} />} /> : <ExpoImage source={{ uri: thumbnail }} contentFit="contain" cachePolicy="disk" style={styles.previewImage} />) : <AppIcon name={isVideo ? "videocam" : "image"} color="#FFFFFF88" size={34} />}
    </View>;
  }

  return <View style={[styles.previewPage, { width, height }]}>
    {uri && !failed ? (isVideo ? <MediaVideoStage uri={uri} /> : <ExpoImage source={{ uri }} contentFit="contain" cachePolicy="disk" onError={() => {
      if (fallbackUri && uri !== fallbackUri) setUri(fallbackUri);
      else setFailed(true);
    }} style={styles.previewImage} />) : (
      <View style={styles.previewUnavailable}>
        <AppIcon name={isVideo ? "videocam-off" : "image"} color="#FFFFFFAA" size={36} />
        <Text style={styles.previewUnavailableText}>{failed ? "Media could not be loaded. Check your connection." : "Loading preview…"}</Text>
      </View>
    )}
  </View>;
}

function MediaVideoStage({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (instance) => { instance.loop = false; instance.pause(); });
  return <ChatVideoPlayer player={player} style={styles.previewVideo} />;
}

async function saveSharedMediaToDevice(message: ChatMessageWithAttachment): Promise<void> {
  const authorized = await resolveChatAttachment(message.attachment);
  if (!authorized.uri) throw new Error("Attachment is unavailable");
  if (Platform.OS === "web") {
    const anchor = document.createElement("a");
    anchor.href = authorized.uri;
    anchor.download = authorized.name || "stutor-media";
    anchor.click();
    return;
  }
  if (!(await Sharing.isAvailableAsync())) throw new Error("Save is unavailable on this device");
  let localUri = authorized.uri;
  if (/^https?:\/\//i.test(localUri)) {
    const safeName = (authorized.name || "shared-media").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
    localUri = (await File.downloadFileAsync(localUri, new File(Paths.cache, `stutor-${Date.now()}-${safeName}`), { idempotent: true })).uri;
  }
  const mimeType = chatAttachmentMimeType(authorized, "application/octet-stream");
  await Sharing.shareAsync(localUri, { dialogTitle: `Save ${authorized.name || "media"}`, mimeType });
}

function FileRow({
  message,
  palette,
  voicePlaybackScope,
  expanded,
  onExpand,
  onCollapse,
  onPress,
  onDeleteMessage,
}: {
  message: ChatMessageWithAttachment;
  palette: ReturnType<typeof useStuTorPalette>;
  voicePlaybackScope: string;
  expanded: boolean;
  onExpand: () => void;
  onCollapse: () => void;
  onPress: () => void;
  onDeleteMessage?: (message: ChatMessageWithAttachment) => void;
}) {
  const attachment = message.attachment;
  const mimeType = chatAttachmentMimeType(attachment, "application/octet-stream").toLowerCase();
  if (attachment.kind === "voice" || mimeType.startsWith("audio/")) {
    return <VoiceFileRow message={message} palette={palette} scopeKey={voicePlaybackScope} expanded={expanded} onExpand={onExpand} onCollapse={onCollapse} onDeleteMessage={onDeleteMessage} />;
  }
  const icon = mimeType.startsWith("audio/")
    ? "mic"
    : mimeType === "application/pdf"
      ? "picture-as-pdf"
      : "attach-file";
  const sharedAt = formatSharedDate(message.sentAt);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Preview shared file ${attachment.name || "attachment"}`}
      accessibilityHint="Opens the existing chat attachment preview"
      style={({ pressed }) => [styles.fileRow, { backgroundColor: palette.cardAlt, borderColor: palette.border, opacity: pressed ? 0.76 : 1 }]}
    >
      <View style={[styles.fileIcon, { backgroundColor: palette.accentSoft }]}>
        <AppIcon name={icon} color={palette.accent} size={21} />
      </View>
      <View style={styles.fileCopy}>
        <Text numberOfLines={1} style={[styles.fileName, { color: palette.text }]}>{attachment.name || "Shared file"}</Text>
        <Text numberOfLines={1} style={[styles.fileMeta, { color: palette.muted }]}>
          {message.sender}{sharedAt ? ` · ${sharedAt}` : ""}
        </Text>
      </View>
      <AppIcon name="chevron-right" color={palette.muted} size={20} />
    </Pressable>
  );
}

function VoiceFileRow({
  message,
  palette,
  scopeKey,
  expanded,
  onExpand,
  onCollapse,
  onDeleteMessage,
}: {
  message: ChatMessageWithAttachment;
  palette: ReturnType<typeof useStuTorPalette>;
  scopeKey: string;
  expanded: boolean;
  onExpand: () => void;
  onCollapse: () => void;
  onDeleteMessage?: (message: ChatMessageWithAttachment) => void;
}) {
  const [resolved, setResolved] = useState(() => message.attachment.storagePath ? { ...message.attachment, uri: undefined } : message.attachment);
  const [loading, setLoading] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [autoplayWhenReady, setAutoplayWhenReady] = useState(false);
  const [actionsVisible, setActionsVisible] = useState(false);
  const [actionError, setActionError] = useState("");
  const attachment = message.attachment;
  const playerAttachment = { ...resolved, kind: "voice" as const };

  const loadForPlayback = async () => {
    if (loading) return;
    setLoading(true);
    setUnavailable(false);
    try {
      setResolved(await resolveChatAttachment(attachment));
      setAutoplayWhenReady(true);
    } catch {
      setUnavailable(true);
    } finally {
      setLoading(false);
    }
  };

  const saveToDevice = async () => {
    try {
      setActionError("");
      await saveSharedMediaToDevice(message);
    } catch {
      setActionError("Could not download this voice message. Check your connection and try again.");
      setActionsVisible(true);
    }
  };

  const showActions = () => { setActionError(""); setActionsVisible(true); };

  const sharedAt = formatSharedDate(message.sentAt);
  return (
    <View style={[styles.voiceRow, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
      {expanded ? (
        <View style={styles.voiceExpanded}>
          <View style={styles.voiceExpandedPlayer}>
          <ChatVoicePlayer
            attachment={playerAttachment}
            mine={message.mine}
            scopeKey={scopeKey}
            messageId={message.id}
            loading={loading}
            unavailable={unavailable}
            onRetry={() => void loadForPlayback()}
            onPlaybackStop={onCollapse}
            onMessageLongPress={showActions}
            longPressDelayMs={2000}
            autoplayWhenReady={autoplayWhenReady}
            compact
          />
          </View>
          <View style={styles.voiceActionsColumn}>
            <Pressable onPress={showActions} onLongPress={showActions} delayLongPress={2000} accessibilityRole="button" accessibilityLabel="Voice message download and delete options" style={styles.voiceMenuTouch}>
              <AppIcon name="more-vert" color={palette.muted} size={21} />
            </Pressable>
            <Pressable onPress={onCollapse} accessibilityRole="button" accessibilityLabel="Collapse voice message" style={styles.voiceMenuTouch}>
              <AppIcon name="expand-less" color={palette.muted} size={21} />
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={styles.voiceCompact}>
          <Pressable
            onPress={() => { onExpand(); void loadForPlayback(); }}
            onLongPress={showActions}
            delayLongPress={2000}
            accessibilityRole="button"
            accessibilityLabel={`Play ${attachment.name || "voice message"}`}
            accessibilityHint="Tap to play, or hold for download and delete options"
            style={styles.voiceCompactMain}
          >
            <View style={[styles.voicePlayIcon, { backgroundColor: palette.accentSoft }]}>
              {loading ? <ActivityIndicator color={palette.accent} size="small" /> : <AppIcon name="play-arrow" color={palette.accent} size={23} />}
            </View>
            <View style={styles.voiceCompactCopy}>
              <Text numberOfLines={1} style={[styles.fileName, { color: palette.text }]}>{attachment.name || "Voice message"}</Text>
              <Text numberOfLines={1} style={[styles.fileMeta, { color: palette.muted }]}>{message.sender}{sharedAt ? ` · ${sharedAt}` : ""}</Text>
            </View>
          </Pressable>
          <Pressable onPress={showActions} onLongPress={showActions} delayLongPress={2000} accessibilityRole="button" accessibilityLabel="Voice message download and delete options" hitSlop={8} style={styles.voiceMenuTouch}>
            <AppIcon name="more-vert" color={palette.muted} size={20} />
          </Pressable>
        </View>
      )}
      <Modal transparent visible={actionsVisible} animationType="fade" onRequestClose={() => setActionsVisible(false)}>
        <View style={styles.voiceActionsBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setActionsVisible(false)} accessibilityRole="button" accessibilityLabel="Close voice message actions" />
          <View style={[styles.voiceActionsSheet, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <Text style={[styles.voiceActionsTitle, { color: palette.text }]}>Voice message</Text>
            {actionError ? <Text accessibilityRole="alert" style={[styles.voiceActionsError, { color: palette.error }]}>{actionError}</Text> : null}
            <Pressable onPress={() => { setActionsVisible(false); void saveToDevice(); }} accessibilityRole="button" accessibilityLabel="Download voice message to device" style={[styles.voiceActionButton, { borderColor: palette.border }]}>
              <AppIcon name="download" color={palette.accent} size={19} />
              <Text style={[styles.voiceActionText, { color: palette.text }]}>Download to device</Text>
            </Pressable>
            {onDeleteMessage ? <Pressable onPress={() => { setActionsVisible(false); onDeleteMessage(message); }} accessibilityRole="button" accessibilityLabel="Delete voice message for me" style={[styles.voiceActionButton, { borderColor: palette.error }]}>
              <AppIcon name="delete-outline" color={palette.error} size={19} />
              <Text style={[styles.voiceActionText, { color: palette.error }]}>Delete for me</Text>
            </Pressable> : null}
            <Pressable onPress={() => setActionsVisible(false)} accessibilityRole="button" style={styles.voiceActionCancel}>
              <Text style={[styles.voiceActionText, { color: palette.muted }]}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function EmptyState({
  icon,
  label,
  palette,
}: {
  icon: ComponentProps<typeof AppIcon>["name"];
  label: string;
  palette: ReturnType<typeof useStuTorPalette>;
}) {
  return (
    <View style={styles.empty}>
      <AppIcon name={icon} color={palette.muted} size={28} />
      <Text style={[styles.emptyText, { color: palette.muted }]}>{label}</Text>
    </View>
  );
}

function formatSharedDate(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const days = Math.floor((Date.now() - date.getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { flex: 1, position: "relative", minHeight: 0 },
  header: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, borderBottomWidth: 1 },
  headerCopy: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 18, fontWeight: "900" },
  subtitle: { fontSize: 11, fontWeight: "700" },
  headerSpacer: { width: 10 },
  tabs: { flexDirection: "row", borderBottomWidth: 1, paddingHorizontal: 8 },
  tab: { flex: 1, minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderBottomWidth: 2 },
  tabText: { fontSize: 13, fontWeight: "900" },
  tabCount: { fontSize: 11, fontWeight: "800" },
  gridContent: { width: "100%", alignSelf: "center", flexGrow: 1, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 24 },
  gridRow: { justifyContent: "flex-start" },
  mediaTile: { margin: 1, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  thumbnail: { width: "100%", height: "100%" },
  thumbnailFallback: { flex: 1, width: "100%", alignItems: "center", justifyContent: "center" },
  videoBadge: { position: "absolute", right: 6, bottom: 6, borderRadius: 20, backgroundColor: "#07101ACC", padding: 2 },
  videoName: { position: "absolute", left: 5, right: 38, bottom: 7, color: "#FFFFFF", fontSize: 10, fontWeight: "800", textShadowColor: "#000000CC", textShadowRadius: 4 },
  previewOverlay: { ...StyleSheet.absoluteFill, zIndex: 20, elevation: 20, alignItems: "stretch" },
  previewToolbar: { minHeight: 70, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingTop: 12, backgroundColor: "#05070D" },
  previewBack: { width: 42, height: 44, alignItems: "center", justifyContent: "center" },
  previewTitle: { flex: 1, color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  previewTitleCopy: { flex: 1, minWidth: 0 },
  previewCounter: { color: "#FFFFFFAA", fontSize: 11, fontWeight: "700" },
  previewDownload: { width: 42, height: 44, alignItems: "center", justifyContent: "center" },
  disabledAction: { opacity: 0.45 },
  downloadFeedback: { position: "absolute", top: 62, left: 16, right: 16, zIndex: 2, alignItems: "center", borderRadius: 12, backgroundColor: "#101722E8", padding: 10 },
  downloadFeedbackText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700", textAlign: "center" },
  previewPager: { flex: 1, width: "100%", backgroundColor: "#05070D" },
  previewPage: { flex: 1, width: "100%", alignItems: "stretch", justifyContent: "center", backgroundColor: "#05070D" },
  previewImage: { flex: 1, width: "100%", backgroundColor: "#05070D" },
  previewVideo: { flex: 1, width: "100%", backgroundColor: "#05070D" },
  previewUnavailable: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, backgroundColor: "#05070D", padding: 24 },
  previewUnavailableText: { color: "#FFFFFFCC", textAlign: "center", fontSize: 13, lineHeight: 19 },
  previewFooter: { minHeight: 36, justifyContent: "center", paddingHorizontal: 14, backgroundColor: "#05070D" },
  previewFooterText: { color: "#FFFFFFBB", fontSize: 11, fontWeight: "700" },
  fileContent: { width: "100%", alignSelf: "center", flexGrow: 1, padding: 14, gap: 8 },
  fileRow: { minHeight: 68, borderWidth: 1, borderRadius: 15, padding: 10, flexDirection: "row", alignItems: "center", gap: 11 },
  voiceRow: { borderWidth: 1, borderRadius: 13, padding: 8, gap: 7 },
  voiceCompact: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 5 },
  voiceCompactMain: { flex: 1, minWidth: 0, minHeight: 54, flexDirection: "row", alignItems: "center", gap: 10 },
  voicePlayIcon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  voiceCompactCopy: { flex: 1, minWidth: 0, gap: 3 },
  voiceExpanded: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 4 },
  voiceExpandedPlayer: { flex: 1, minWidth: 0 },
  voiceActionsColumn: { alignItems: "center", justifyContent: "center" },
  voiceMenuTouch: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  voiceActionsBackdrop: { flex: 1, alignItems: "center", justifyContent: "flex-end", padding: 16, backgroundColor: "#00000077" },
  voiceActionsSheet: { width: "100%", maxWidth: 420, borderWidth: 1, borderRadius: 18, padding: 14, gap: 8 },
  voiceActionsTitle: { fontSize: 15, fontWeight: "900", paddingHorizontal: 4, paddingBottom: 4 },
  voiceActionsError: { fontSize: 12, fontWeight: "700", paddingHorizontal: 4 },
  voiceActionButton: { minHeight: 48, borderWidth: 1, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12 },
  voiceActionText: { fontSize: 13, fontWeight: "800" },
  voiceActionCancel: { minHeight: 42, alignItems: "center", justifyContent: "center" },
  fileIcon: { width: 42, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  fileCopy: { flex: 1, minWidth: 0, gap: 4 },
  fileName: { fontSize: 13, fontWeight: "900" },
  fileMeta: { fontSize: 11, fontWeight: "700" },
  empty: { flexGrow: 1, minHeight: 200, alignItems: "center", justifyContent: "center", gap: 10, padding: 26 },
  emptyText: { fontSize: 13, fontWeight: "700", textAlign: "center", lineHeight: 19 },
});
