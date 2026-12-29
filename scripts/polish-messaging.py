from pathlib import Path
import re

root = Path('/home/ubuntu/stutor-mobile')
messages_path = root / 'app' / '(tabs)' / 'messages.tsx'
chat_path = root / 'app' / 'chat' / '[id].tsx'

messages = messages_path.read_text()
messages = messages.replace(
    'import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";\n',
    'import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";\nimport { Image as ExpoImage } from "expo-image";\n',
)
messages = messages.replace(
    'import { useStuTor } from "@/lib/stutor-state";\n',
    'import { useStuTor, type ChatMessage, type Contact } from "@/lib/stutor-state";\n',
)
messages = messages.replace(
    'import { isMessagePinned } from "@/lib/message-pin-utils";\n',
    'import { isMessagePinned } from "@/lib/message-pin-utils";\nimport { resolveChatAttachment } from "@/lib/chat-attachment-resolver";\n',
)
old_header = '<IconButton icon="group-add" label="Create study group" onPress={openGroupComposer} filled={!isTutor} />{isTutor ? <IconButton icon="notifications-active" label="Send student note or alert" onPress={openNotice} filled /> : null}<IconButton icon="edit-square" label="New conversation" onPress={() => router.push("/discover")} filled={!isTutor} />'
new_header = '<IconButton icon="group-add" label="Create study group" onPress={openGroupComposer} filled={!isTutor} /><IconButton icon="edit-square" label="New conversation" onPress={() => router.push("/discover")} filled={!isTutor} />'
if old_header not in messages:
    raise SystemExit('header action marker not found')
messages = messages.replace(old_header, new_header)

pattern = re.compile(r'    <View style=\{styles\.list\}>\{visibleChats\.map\(\(contact, index\) => \{.*?</View>\n    \{orderedGroups\.length', re.DOTALL)
replacement = '''    <View style={styles.list}>{visibleChats.map((contact, index) => {
      const thread = conversations[contact.id] || [];
      const latest = thread[thread.length - 1];
      const unread = unreadCount(thread, localUid);
      return <ConversationRow key={contact.id} contact={contact} latest={latest} unread={unread} pinned={pinnedChatIds.includes(contact.id)} index={index} onOpen={() => router.push({ pathname: "/chat/[id]", params: { id: contact.id } })} onLongPress={() => setChatOptionsContactId(contact.id)} onOptions={() => setChatOptionsContactId(contact.id)} />;
    })}</View>
    {orderedGroups.length'''
messages, count = pattern.subn(replacement, messages, count=1)
if count != 1:
    raise SystemExit(f'conversation list marker matched {count} times')

component_marker = '\nfunction GroupComposerModal('
if component_marker not in messages:
    raise SystemExit('component insertion marker not found')
component = r'''

function ConversationRow({ contact, latest, unread, pinned, index, onOpen, onLongPress, onOptions }: { contact: Contact; latest?: ChatMessage; unread: number; pinned: boolean; index: number; onOpen: () => void; onLongPress: () => void; onOptions: () => void }) {
  const palette = useStuTorPalette();
  const chatVisual = chatVisualTokens(palette);
  const preview = latest?.text || (latest?.attachment ? latest.attachment.kind === "image" ? "Photo" : latest.attachment.kind === "file" ? "PDF document" : "Voice message" : "Start a thoughtful conversation.");
  return <Pressable onPress={onOpen} onLongPress={onLongPress} delayLongPress={380} style={({ pressed }) => ({ opacity: pressed ? .72 : 1 })}>
    <Card index={index} style={[styles.thread, { backgroundColor: chatVisual.threadSurface, borderColor: chatVisual.threadBorder }]}>
      <Avatar name={contact.name} tint={contact.tint} uri={contact.avatarUri} size={52} />
      <View style={styles.threadCopy}>
        <View style={styles.threadTop}>
          <View style={styles.threadNameRow}><Text numberOfLines={1} style={[styles.threadName, { color: palette.text }]}>{contact.name}</Text>{unread ? <View style={[styles.unreadBadge, { backgroundColor: palette.accent }]}><Text style={styles.unreadBadgeText}>{unread > 99 ? "99+" : unread}</Text></View> : null}</View>
          <View style={styles.threadStatus}>{pinned ? <Text style={[styles.pinnedText, { color: palette.accent }]}>Pinned</Text> : null}<Text style={[styles.time, { color: palette.muted }]}>{latest?.sentAt ? formatRelativeChatDate(latest.sentAt) : "New"}</Text></View>
        </View>
        <View style={styles.threadPreviewRow}>{latest?.attachment && latest.attachment.kind !== "image" ? <View style={[styles.threadPreviewIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name={latest.attachment.kind === "file" ? "picture-as-pdf" : "mic"} color={palette.accent} size={15} /></View> : null}<Text numberOfLines={1} style={[styles.threadText, { color: palette.muted }]}>{preview}</Text></View>
      </View>
      {latest?.attachment?.kind === "image" ? <InboxImageThumbnail attachment={latest.attachment} /> : null}
      <IconButton icon="more-horiz" label={`More actions for ${contact.name}`} onPress={onOptions} />
    </Card>
  </Pressable>;
}

function InboxImageThumbnail({ attachment }: { attachment: NonNullable<ChatMessage["attachment"]> }) {
  const [resolved, setResolved] = useState(attachment);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    if (attachment.uri) { setResolved(attachment); return () => { active = false; }; }
    if (!attachment.storagePath) { setResolved(attachment); return () => { active = false; }; }
    void resolveChatAttachment(attachment).then((next) => { if (active) setResolved(next); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [attachment.storagePath, attachment.uri]);
  return <View style={styles.threadImageThumb}>{resolved.uri && !failed ? <ExpoImage source={{ uri: resolved.uri }} contentFit="cover" transition={180} cachePolicy="disk" style={styles.threadImage} onError={() => setFailed(true)} /> : <View style={styles.threadImageFallback}><AppIcon name={failed ? "broken-image" : "image"} color="#FFFFFF" size={21} /></View>}<View style={styles.threadImageBadge}><AppIcon name="zoom-in" color="#FFFFFF" size={12} /></View></View>;
}
'''
messages = messages.replace(component_marker, component + component_marker, 1)

old_styles = 'threadCopy: { flex: 1, gap: 5 }, threadPreviewRow: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }, threadPreviewIcon: { width: 24, height: 24, borderRadius: 8, alignItems: "center", justifyContent: "center" }, threadTop:'
new_styles = 'threadCopy: { flex: 1, gap: 5, minWidth: 0 }, threadPreviewRow: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }, threadPreviewIcon: { width: 24, height: 24, borderRadius: 8, alignItems: "center", justifyContent: "center" }, threadImageThumb: { width: 58, height: 58, borderRadius: 15, overflow: "hidden", position: "relative", backgroundColor: "#263453" }, threadImage: { width: "100%", height: "100%" }, threadImageFallback: { flex: 1, alignItems: "center", justifyContent: "center" }, threadImageBadge: { position: "absolute", right: 5, bottom: 5, width: 21, height: 21, borderRadius: 11, backgroundColor: "#101828AA", alignItems: "center", justifyContent: "center" }, threadTop:'
if old_styles not in messages:
    raise SystemExit('inbox style marker not found')
messages = messages.replace(old_styles, new_styles, 1)
messages_path.write_text(messages)

chat = chat_path.read_text()
chat = chat.replace(
    'import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from "react-native-reanimated";\n',
    'import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from "react-native-reanimated";\n',
)
chat = chat.replace(
    'slideX.value = withTiming(direction > 0 ? -distance : distance, { duration: 280 }, (finished) => {',
    'slideX.value = withTiming(direction > 0 ? -distance : distance, { duration: 420, easing: Easing.out(Easing.cubic) }, (finished) => {',
)
chat = chat.replace(
    'transition={240} cachePolicy="disk" style={styles.viewerImage}',
    'transition={280} cachePolicy="disk" style={styles.viewerImage}',
)
chat = chat.replace(
    'const inlineImageWidth = Math.min(320, Math.max(238, windowWidth - 76));\n  const inlineImageHeight = Math.round(inlineImageWidth * 0.72);',
    'const inlineImageWidth = Math.min(344, Math.max(252, windowWidth - 64));\n  const inlineImageHeight = Math.round(inlineImageWidth * 0.78);',
)
chat = chat.replace(
    'source={{ uri: photo.uri }} contentFit="cover" transition={180} cachePolicy="disk"',
    'source={photo.uri ? { uri: photo.uri } : undefined} contentFit="cover" transition={220} cachePolicy="disk"',
)
chat = chat.replace(
    'const photoGridWidth = Math.min(320, Math.max(238, windowWidth - 76));\n  const photoCellWidth = Math.floor((photoGridWidth - 5) / 2);',
    'const photoGridWidth = Math.min(344, Math.max(252, windowWidth - 64));\n  const photoCellWidth = Math.floor((photoGridWidth - 5) / 2);',
)
chat = chat.replace(
    'sentPhotoGrid: { width: 320, minHeight: 240',
    'sentPhotoGrid: { width: 344, minHeight: 258',
)
chat = chat.replace(
    'sentPhotoCell: { width: 157, height: 122',
    'sentPhotoCell: { width: 169, height: 132',
)
chat = chat.replace(
    'sentPhotoSingle: { width: 320, height: 236',
    'sentPhotoSingle: { width: 344, height: 268',
)
chat = chat.replace(
    'sentPhotoFeature: { width: 157, height: 245',
    'sentPhotoFeature: { width: 169, height: 270',
)
chat_path.write_text(chat)
print('Updated inbox thumbnails, inline media sizing, and eased viewer navigation.')
