from pathlib import Path
import re

root = Path('/home/ubuntu/stutor-mobile')
chat = root / 'app/chat/[id].tsx'
text = chat.read_text()

# Remove filename and metadata text from inline image cards while preserving tap-to-open and download affordances.
old = re.compile(r'if \(resolved\.kind === "image"\) return <Pressable onPress=\{\(\) => onOpenAttachment\(resolved\)\}.*?</Pressable>;', re.DOTALL)
new = '''if (resolved.kind === "image") return <Pressable onPress={() => onOpenAttachment(resolved)} style={({ pressed }) => [styles.inlineImageAttachment, { width: inlineImageWidth, backgroundColor: surface, opacity: pressed ? .82 : 1 }]} accessibilityRole="imagebutton" accessibilityLabel="Open image full screen"><View style={styles.inlineImageFrame}><ExpoImage source={resolved.uri ? { uri: resolved.uri } : undefined} contentFit="cover" transition={180} cachePolicy="disk" onLoadStart={() => setImageLoading(true)} onLoad={() => setImageLoading(false)} onLoadEnd={() => setImageLoading(false)} onError={() => { setImageLoading(false); setUnavailable(true); }} style={[styles.inlineImage, { height: inlineImageHeight, backgroundColor: palette.cardAlt }]} />{imageLoading ? <View style={styles.imageLoadingOverlay}><ActivityIndicator size="small" color={palette.accent} /><Text style={[styles.imageLoadingText, { color: palette.muted }]}>Loading image…</Text></View> : null}<View style={styles.inlineImageActions}><AppIcon name="zoom-in" color="#FFFFFF" size={16} /><Pressable onPress={(event) => { event.stopPropagation?.(); onDownload(resolved); }} hitSlop={8} accessibilityLabel="Download image"><AppIcon name="download" color="#FFFFFF" size={18} /></Pressable></View></View></Pressable>;'''
text, count = old.subn(new, text, count=1)
if count != 1:
    raise SystemExit(f'inline image renderer matched {count} times')

# Remove image filenames from the full-screen viewer header; retain a neutral photo label and gallery count.
text = text.replace('<Text numberOfLines="1" style={styles.imageViewerName}>{current?.name || "Image"}</Text>{items.length > 1 ? <Text style={styles.imageViewerCount}>{index + 1} / {items.length}</Text> : null}', '<Text style={styles.imageViewerCount}>{items.length > 1 ? `${index + 1} / ${items.length}` : "Photo"}</Text>')
text = text.replace('accessibilityLabel={`Download ${current?.name || "image"}`}', 'accessibilityLabel="Download image"')
text = text.replace('inlineImageCaption: { paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 7 }, attachmentName: { fontSize: 12, fontWeight: "900" }, attachmentMeta: { fontSize: 10, fontWeight: "600", marginTop: 2, paddingHorizontal: 11 }', 'inlineImageActions: { position: "absolute", left: 9, right: 9, bottom: 9, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 7, paddingVertical: 5, borderRadius: 10, backgroundColor: "#10182899" }, attachmentName: { fontSize: 12, fontWeight: "900" }, attachmentMeta: { fontSize: 10, fontWeight: "600", marginTop: 2, paddingHorizontal: 11 }')
chat.write_text(text)

# Discover profile links must use the local contact id, while message buttons keep the chat id.
discover = root / 'app/(tabs)/discover.tsx'
text = discover.read_text()
text = text.replace('params: { id: searchedProfile.uniqueId }', 'params: { id: searchedContact?.id || searchedProfile.uniqueId }')
text = text.replace('params: { id: contact.uniqueId }', 'params: { id: contact.id }')
discover.write_text(text)

# Inbox preview: unread count gets recipient-friendly copy; otherwise show the latest text or attachment type.
inbox = root / 'app/(tabs)/messages.tsx'
text = inbox.read_text()
text = text.replace('const preview = latest?.text || (latest?.attachment ? latest.attachment.kind === "image" ? "Photo" : latest.attachment.kind === "file" ? "PDF document" : "Voice message" : "Start a thoughtful conversation.");', 'const preview = conversationPreview(latest, unread);')
marker = '\nfunction ConversationRow('
helper = '''\nfunction conversationPreview(latest: ChatMessage | undefined, unread: number): string {\n  if (unread > 1) return `${unread} new messages`;\n  if (unread === 1) return "1 new message";\n  if (latest?.attachment?.kind === "voice") return "Sent a voice message";\n  if (latest?.attachment) return "Sent an attachment";\n  return latest?.text?.trim() || "Start a thoughtful conversation.";\n}\n'''
if 'function conversationPreview(' not in text:
    if marker not in text:
        raise SystemExit('conversation row marker not found')
    text = text.replace(marker, helper + marker, 1)
inbox.write_text(text)

print('Applied requested messaging and Discover refinements.')
