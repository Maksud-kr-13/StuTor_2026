import { useCallback, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
  type TextInputInstance,
} from "react-native";
import { router, useFocusEffect } from "expo-router";

import { AppIcon, Avatar, Card, PrimaryButton, ProfileBanner, SectionTitle, StuTorScreen } from "@/components/stutor-ui";
import { findPublicProfile } from "@/lib/firestore-realtime";
import { useStuTor } from "@/lib/stutor-state";
import { isPendingConnectionRequest } from "@/lib/connection-notification-badge";
import { screenAccent, screenForeground, STUTOR_THEMES } from "@/lib/stutor-utils";
import { getResponsiveLayout } from "@/lib/responsive-layout";

type SearchFeedback = { kind: "not-found" | "unavailable"; message: string };

export default function DiscoverScreen() {
  const { profile, theme, contacts, requests, approvedConnectionRequestIds, blockedAccounts, connectionRequestLoadError, retryConnectionRequests, requestConnectionByUniqueId, cancelPendingConnectionRequest, respondToRequest, markConnectionNotificationsSeen } = useStuTor();
  const palette = STUTOR_THEMES[theme];
  const { width, height } = useWindowDimensions();
  const layout = getResponsiveLayout(width, height);
  const screenText = screenForeground(palette);
  const screenAccentColor = screenAccent(palette);
  const [query, setQuery] = useState("");
  const [searchedProfile, setSearchedProfile] = useState<typeof contacts[number]>();
  const [searchingId, setSearchingId] = useState<string | null>(null);
  const [searchFeedback, setSearchFeedback] = useState<SearchFeedback | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [pendingRequestUniqueId, setPendingRequestUniqueId] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [respondingRequestIds, setRespondingRequestIds] = useState<string[]>([]);
  const [requestErrors, setRequestErrors] = useState<Record<string, string>>({});
  const [roleFilter, setRoleFilter] = useState<"all" | "student" | "tutor">("all");
  const [discoverView, setDiscoverView] = useState<"circle" | "requests">("circle");
  const [requestCategory, setRequestCategory] = useState<"received" | "sent">("received");
  const searchInputRef = useRef<TextInputInstance>(null);
  const searchSequenceRef = useRef(0);
  const searchLocksRef = useRef(new Set<string>());
  const connectingIdsRef = useRef(new Set<string>());
  const cancellingIdsRef = useRef(new Set<string>());
  const respondingRequestIdsRef = useRef(new Set<string>());
  const blockedIds = new Set(blockedAccounts.map((account) => account.uniqueId.trim().toUpperCase()));
  const connectedIds = new Set(contacts.filter((contact) => contact.status === "connected").map((contact) => contact.uniqueId.trim().toUpperCase()));
  const visibleRequests = requests.filter((request) => isPendingConnectionRequest(request) && !blockedIds.has(request.uniqueId.trim().toUpperCase()) && !connectedIds.has(request.uniqueId.trim().toUpperCase()));
  const visibleOutgoingRequests = contacts.filter((contact) => contact.status === "pending" && !blockedIds.has(contact.uniqueId.trim().toUpperCase()) && !connectedIds.has(contact.uniqueId.trim().toUpperCase()));
  const viewedNotificationRef = useRef({ incomingRequestIds: [] as string[], approvalIds: [] as string[] });
  viewedNotificationRef.current = { incomingRequestIds: visibleRequests.map((request) => request.id), approvalIds: approvedConnectionRequestIds };
  useFocusEffect(useCallback(() => {
    markConnectionNotificationsSeen(viewedNotificationRef.current);
  }, [markConnectionNotificationsSeen]));
  const normalizedQuery = query.trim().toLowerCase();
  const results = contacts.filter((contact) => !blockedIds.has(contact.uniqueId.trim().toUpperCase()) && (roleFilter === "all" || contact.role === roleFilter) && `${contact.name} ${contact.uniqueId} ${contact.subject}`.toLowerCase().includes(normalizedQuery));
  const searchedContact = searchedProfile ? contacts.find((contact) => contact.uniqueId === searchedProfile.uniqueId) : undefined;
  const searchedRequestIsPending = Boolean(searchedProfile && (searchedContact?.status === "pending" || pendingRequestUniqueId === searchedProfile.uniqueId));

  const connectByUniqueId = async (uniqueId: string) => {
    if (connectingIdsRef.current.size > 0) return;
    connectingIdsRef.current.add(uniqueId);
    setConnectingId(uniqueId);
    setConnectionError(null);
    try {
      await requestConnectionByUniqueId(uniqueId);
      Alert.alert("Request sent", "The connection will become active when the other member approves it.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Check the unique ID and connection, then try again.";
      if (/already pending/i.test(message)) setPendingRequestUniqueId(uniqueId.trim().toUpperCase());
      setConnectionError(message);
      Alert.alert("Connection unavailable", message);
    } finally {
      connectingIdsRef.current.delete(uniqueId);
      setConnectingId(null);
    }
  };

  const cancelByContactId = async (contactId: string) => {
    if (cancellingIdsRef.current.has(contactId)) return;
    cancellingIdsRef.current.add(contactId);
    setCancellingId(contactId);
    setConnectionError(null);
    try {
      await cancelPendingConnectionRequest(contactId);
      if (searchedProfile && (searchedProfile.uniqueId === contactId || searchedContact?.id === contactId)) setPendingRequestUniqueId(null);
      Alert.alert("Request canceled", "You can send a new connection request later.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "The request could not be canceled. Check your connection and try again.";
      setConnectionError(message);
      Alert.alert("Cancellation unavailable", message);
    } finally {
      cancellingIdsRef.current.delete(contactId);
      setCancellingId(null);
    }
  };

  const handleRequestResponse = async (requestId: string, accept: boolean) => {
    if (respondingRequestIdsRef.current.has(requestId)) return;
    respondingRequestIdsRef.current.add(requestId);
    setRespondingRequestIds((current) => current.includes(requestId) ? current : [...current, requestId]);
    setRequestErrors((current) => { const next = { ...current }; delete next[requestId]; return next; });
    try {
      await respondToRequest(requestId, accept);
    } catch {
      const action = accept ? "accept" : "decline";
      setRequestErrors((current) => ({ ...current, [requestId]: `Could not ${action} this request. It is still pending; check your connection and try again.` }));
    } finally {
      respondingRequestIdsRef.current.delete(requestId);
      setRespondingRequestIds((current) => current.filter((id) => id !== requestId));
    }
  };

  const searchById = async () => {
    const uniqueId = query.trim().toUpperCase();
    if (uniqueId.length !== 6) {
      setSearchFeedback({ kind: "unavailable", message: "Enter the complete six-character StuTor ID to search." });
      return;
    }
    if (searchLocksRef.current.has(uniqueId)) return;
    searchLocksRef.current.add(uniqueId);
    const sequence = ++searchSequenceRef.current;
    setSearchingId(uniqueId);
    setSearchFeedback(null);
    setSearchedProfile(undefined);
    setPendingRequestUniqueId(null);
    try {
      const result = await findPublicProfile(uniqueId);
      if (sequence !== searchSequenceRef.current || query.trim().toUpperCase() !== uniqueId) return;
      if (!result) {
        setSearchFeedback({ kind: "not-found", message: "ID not found. Check the six characters or ask them to share their StuTor ID." });
        return;
      }
      setSearchedProfile(result);
    } catch {
      if (sequence === searchSequenceRef.current && query.trim().toUpperCase() === uniqueId) {
        setSearchFeedback({ kind: "unavailable", message: "Search is temporarily unavailable. Check your connection and try again." });
      }
    } finally {
      searchLocksRef.current.delete(uniqueId);
      if (sequence === searchSequenceRef.current) setSearchingId(null);
    }
  };

  const updateQuery = (value: string) => {
    setQuery(value);
    searchSequenceRef.current += 1;
    setSearchingId(null);
    setSearchedProfile(undefined);
    setPendingRequestUniqueId(null);
    setSearchFeedback(null);
    setConnectionError(null);
  };

  const clearQueryAndFocus = () => {
    if (query) updateQuery("");
    searchInputRef.current?.focus();
  };


  return <StuTorScreen keyboardAware><ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scroll, { paddingHorizontal: layout.pageGutter }]}>
    <View style={styles.header}><View><Text style={[styles.kicker, { color: screenAccentColor }]}>DISCOVER</Text><Text style={[styles.title, { color: screenText }]}>People</Text></View></View>
    <Card style={styles.searchCard}>
      <View style={[styles.searchRow, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
        <AppIcon name="search" color={palette.muted} size={21} />
        <TextInput ref={searchInputRef} value={query} onChangeText={updateQuery} placeholder="StuTor ID · 6 characters" placeholderTextColor={palette.muted} style={[styles.searchInput, { color: palette.text }]} autoCapitalize="characters" accessibilityLabel="Search people or enter a StuTor ID" onSubmitEditing={() => { void searchById(); }} returnKeyType="search" />
        <Pressable accessibilityRole="button" accessibilityLabel="Search StuTor ID" disabled={searchingId === query.trim().toUpperCase()} onPress={() => { void searchById(); }}><Text style={[styles.searchAction, { color: palette.accent, opacity: searchingId === query.trim().toUpperCase() ? .55 : 1 }]}>{searchingId === query.trim().toUpperCase() ? "Searching…" : "Search"}</Text></Pressable>
      </View>
    </Card>
    <View style={styles.filterRow} accessibilityRole="tablist">
      {([{ id: "circle", label: "Your circle" }, { id: "requests", label: "Connection requests" }] as const).map((tab) => <Pressable key={tab.id} accessibilityRole="tab" accessibilityState={{ selected: discoverView === tab.id }} accessibilityLabel={tab.label} onPress={() => setDiscoverView(tab.id)} style={[styles.filterChip, { backgroundColor: discoverView === tab.id ? palette.accent : palette.cardAlt, borderColor: discoverView === tab.id ? palette.accent : palette.border }]}><Text style={[styles.filterText, { color: discoverView === tab.id ? "#FFFFFF" : palette.muted }]}>{tab.label}{tab.id === "requests" && visibleRequests.length + visibleOutgoingRequests.length ? ` (${visibleRequests.length + visibleOutgoingRequests.length})` : ""}</Text></Pressable>)}
    </View>
    {discoverView === "circle" ? <>
      {searchFeedback ? <View style={styles.searchFeedback}>
        <Text accessibilityRole="alert" style={[styles.searchFeedbackText, { color: searchFeedback.kind === "unavailable" ? palette.error : palette.muted }]}>{searchFeedback.message}</Text>
        {searchFeedback.kind === "unavailable" && query.trim().length === 6 ? <Pressable accessibilityRole="button" accessibilityLabel="Retry StuTor ID search" onPress={() => { void searchById(); }}><Text style={[styles.searchAction, { color: palette.accent }]}>Try again</Text></Pressable> : null}
      </View> : null}
      {searchedProfile ? <View style={[styles.personCard, { backgroundColor: palette.cardAlt }]}>
        <ProfileBanner color={searchedProfile.bannerColor || palette.accent} uri={searchedProfile.bannerUri} height={64} style={styles.searchedBanner} />
        <View style={styles.personTop}><Pressable accessibilityRole="button" accessibilityLabel={`View ${searchedProfile.name} profile`} onPress={() => router.push({ pathname: "/contact/[id]", params: { id: searchedContact?.id || searchedProfile.uniqueId } })}><Avatar name={searchedProfile.name} tint={searchedProfile.tint} uri={searchedProfile.avatarUri} stockAvatarId={searchedProfile.stockAvatarId} isOnline={searchedProfile.isOnline} size={56} /></Pressable><Text style={[styles.rolePillText, { color: palette.accent }]}>{searchedProfile.role}</Text></View>
        <Text style={[styles.personName, { color: palette.text }]}>{searchedProfile.name}</Text><Text style={[styles.personMeta, { color: palette.muted }]}>{searchedProfile.uniqueId} · {searchedProfile.institution}</Text>
        {searchedRequestIsPending ? <><Text style={[styles.sentLabel, { color: palette.success }]}>Pending</Text><Pressable accessibilityRole="button" accessibilityLabel={`Cancel request to ${searchedProfile.name}`} disabled={cancellingId === (searchedContact?.id || searchedProfile.uniqueId)} onPress={() => { void cancelByContactId(searchedContact?.id || searchedProfile.uniqueId); }} style={({ pressed }) => [styles.cancelAction, { borderColor: palette.border, opacity: pressed || cancellingId === (searchedContact?.id || searchedProfile.uniqueId) ? .55 : 1 }]}><Text style={[styles.cancelActionText, { color: palette.error }]}>{cancellingId === (searchedContact?.id || searchedProfile.uniqueId) ? "Canceling…" : "Cancel"}</Text></Pressable></> : <PrimaryButton accessibilityLabel="Send connection request" label={searchedContact?.status === "connected" ? "Connected" : connectingId === searchedProfile.uniqueId ? "Sending…" : "Connect"} compact loading={connectingId === searchedProfile.uniqueId} disabled={searchedContact?.status === "connected" || connectingId !== null} onPress={() => { void connectByUniqueId(searchedProfile.uniqueId); }} icon={searchedContact?.status === "connected" ? "check-circle" : "person-add"} />}
        {connectionError ? <Text accessibilityRole="alert" style={[styles.connectionError, { color: palette.error }]}>{connectionError}</Text> : null}
      </View> : null}
    {profile?.role === "tutor" ? <Pressable accessibilityRole="button" accessibilityLabel="Open learner game activity" onPress={() => router.push("/learner-game-activity")} style={({ pressed }) => ({ opacity: pressed ? .82 : 1 })}><Card style={[styles.gamificationCard, { backgroundColor: palette.accentSoft, borderColor: palette.accent }]}><View style={[styles.gamificationIcon, { backgroundColor: palette.accent }]}><AppIcon name="sports-esports" color="#FFFFFF" size={19} /></View><View style={styles.gamificationCopy}><Text style={[styles.gamificationEyebrow, { color: palette.accent }]}>TUTOR TOOLS</Text><Text style={[styles.gamificationTitle, { color: palette.text }]}>Learner activity</Text><Text style={[styles.gamificationHint, { color: palette.muted }]}>Streaks and game requests.</Text></View><AppIcon name="chevron-right" color={palette.accent} size={21} /></Card></Pressable> : null}
    <SectionTitle eyebrow="YOUR CIRCLE" title={profile?.role === "student" ? "Tutors & peers" : "Learners"} />
    <View style={styles.filterRow} accessibilityRole="tablist">
      {([{ id: "all", label: "All" }, { id: "student", label: "Students" }, { id: "tutor", label: "Tutors" }] as const).map((filter) => <Pressable key={filter.id} accessibilityRole="tab" accessibilityState={{ selected: roleFilter === filter.id }} accessibilityLabel={`Show ${filter.label.toLowerCase()}`} onPress={() => setRoleFilter(filter.id)} style={[styles.filterChip, { backgroundColor: roleFilter === filter.id ? palette.accent : palette.cardAlt, borderColor: roleFilter === filter.id ? palette.accent : palette.border }]}><Text style={[styles.filterText, { color: roleFilter === filter.id ? "#FFFFFF" : palette.muted }]}>{filter.label}</Text></Pressable>)}
    </View>
    {connectionError && !searchedProfile ? <Text accessibilityRole="alert" style={[styles.connectionError, { color: palette.error }]}>{connectionError}</Text> : null}
    {results.length ? <View style={[styles.people, layout.isTablet && styles.peopleTablet]}>{results.map((contact, index) => <Card key={contact.id} index={index} style={[styles.personCard, layout.isTablet && styles.personCardTablet]}><View style={styles.personTop}><Pressable accessibilityRole="button" accessibilityLabel={`View ${contact.name} profile`} onPress={() => router.push({ pathname: "/contact/[id]", params: { id: contact.id } })}><Avatar name={contact.name} tint={contact.tint} uri={contact.avatarUri} stockAvatarId={contact.stockAvatarId} isOnline={contact.isOnline} size={48} /></Pressable><View style={[styles.rolePill, { backgroundColor: contact.role === "tutor" ? palette.accentSoft : palette.cardAlt }]}><Text style={[styles.rolePillText, { color: contact.role === "tutor" ? palette.accent : palette.muted }]}>{contact.role}</Text></View></View><Text style={[styles.personName, { color: palette.text }]}>{contact.name}</Text><Text style={[styles.personMeta, { color: palette.muted }]}>{contact.uniqueId} · {contact.subject}</Text>{contact.status === "connected" ? <View style={styles.connectedActions}><View style={[styles.connected, { backgroundColor: palette.accentSoft }]}><AppIcon name="verified" size={16} color={palette.success} /><Text style={[styles.connectedText, { color: palette.success }]}>Connected</Text></View><Pressable accessibilityRole="button" accessibilityLabel={`Message ${contact.name}`} onPress={() => router.push({ pathname: "/chat/[id]", params: { id: contact.id } })} style={({ pressed }) => [styles.messageAction, { backgroundColor: palette.accent, opacity: pressed ? .76 : 1 }]}><AppIcon name="send" size={17} color="#FFFFFF" /><Text style={styles.messageActionText}>Message</Text></Pressable></View> : contact.status === "pending" ? <><Text style={[styles.sentLabel, { color: palette.success }]}>Pending</Text><Pressable accessibilityRole="button" accessibilityLabel={`Cancel request to ${contact.name}`} disabled={cancellingId === contact.id} onPress={() => { void cancelByContactId(contact.id); }} style={({ pressed }) => [styles.cancelAction, { borderColor: palette.border, opacity: pressed || cancellingId === contact.id ? .55 : 1 }]}><Text style={[styles.cancelActionText, { color: palette.error }]}>{cancellingId === contact.id ? "Canceling…" : "Cancel"}</Text></Pressable></> : <PrimaryButton label="Connect" compact disabled={connectingId !== null} loading={connectingId === contact.uniqueId} onPress={() => { void connectByUniqueId(contact.uniqueId); }} icon="person-add" />}</Card>)}</View> : <Card style={styles.emptyCard}><Text style={[styles.emptyTitle, { color: palette.text }]}>{query.trim() ? "No matches" : "No people yet"}</Text><Text style={[styles.emptyCopy, { color: palette.muted }]}>{query.trim() ? "Try another name, subject, or StuTor ID." : "Search a six-character StuTor ID to build your circle."}</Text><Pressable accessibilityRole="button" accessibilityLabel={query.trim() ? "Clear search and find people" : "Search by StuTor ID"} onPress={clearQueryAndFocus} style={[styles.emptyAction, { backgroundColor: palette.accentSoft }]}><Text style={[styles.emptyActionText, { color: palette.accent }]}>{query.trim() ? "Clear search" : "Search by ID"}</Text></Pressable></Card>}
    </> : <>
    {connectionRequestLoadError ? <View style={styles.searchFeedback}><Text accessibilityRole="alert" style={[styles.searchFeedbackText, { color: palette.error }]}>{connectionRequestLoadError}</Text><Pressable accessibilityRole="button" accessibilityLabel="Retry loading connection requests" onPress={retryConnectionRequests}><Text style={[styles.searchAction, { color: palette.accent }]}>Try again</Text></Pressable></View> : null}
    <SectionTitle eyebrow="CONNECTIONS" title="Connection requests" />
    <View style={styles.filterRow} accessibilityRole="tablist">
      {([{ id: "received", label: `Received${visibleRequests.length ? ` (${visibleRequests.length})` : ""}` }, { id: "sent", label: `Sent${visibleOutgoingRequests.length ? ` (${visibleOutgoingRequests.length})` : ""}` }] as const).map((tab) => <Pressable key={tab.id} accessibilityRole="tab" accessibilityState={{ selected: requestCategory === tab.id }} accessibilityLabel={`${tab.id} connection requests`} onPress={() => setRequestCategory(tab.id)} style={[styles.filterChip, { backgroundColor: requestCategory === tab.id ? palette.accent : palette.cardAlt, borderColor: requestCategory === tab.id ? palette.accent : palette.border }]}><Text style={[styles.filterText, { color: requestCategory === tab.id ? "#FFFFFF" : palette.muted }]}>{tab.label}</Text></Pressable>)}
    </View>
    {requestCategory === "received" ? visibleRequests.map((request) => {
      const responding = respondingRequestIds.includes(request.id);
      return <Card key={request.id} style={styles.requestCard}>
        <View style={styles.requestRow}><Pressable accessibilityRole="button" accessibilityLabel={`View ${request.name} profile`} onPress={() => router.push({ pathname: "/contact/[id]", params: { id: request.uniqueId } })}><Avatar name={request.name} tint={request.tint} uri={request.avatarUri} stockAvatarId={request.stockAvatarId} isOnline={request.isOnline} /></Pressable><View style={styles.personCopy}><Text style={[styles.personName, { color: palette.text }]}>{request.name}</Text><Text style={[styles.personMeta, { color: palette.muted }]}>{request.uniqueId} · {request.institution}</Text></View><Pressable accessibilityRole="button" accessibilityLabel={`${responding ? "Declining" : "Decline"} request from ${request.name}`} disabled={responding} onPress={() => { void handleRequestResponse(request.id, false); }} style={[styles.roundAction, { borderColor: palette.border, opacity: responding ? .55 : 1 }]}><AppIcon name={responding ? "hourglass-empty" : "close"} size={19} color={palette.muted} /></Pressable><Pressable accessibilityRole="button" accessibilityLabel={`${responding ? "Accepting" : "Accept"} request from ${request.name}`} disabled={responding} onPress={() => { void handleRequestResponse(request.id, true); }} style={[styles.roundAction, { backgroundColor: palette.accent, borderColor: palette.accent, opacity: responding ? .55 : 1 }]}><AppIcon name={responding ? "hourglass-empty" : "check"} size={19} color="#FFFFFF" /></Pressable></View>
        {requestErrors[request.id] ? <Text accessibilityRole="alert" style={[styles.requestError, { color: palette.error }]}>{requestErrors[request.id]}</Text> : null}
      </Card>;
    }) : null}
    {requestCategory === "received" && visibleRequests.length === 0 ? <Card style={styles.emptyCard}><Text style={[styles.emptyTitle, { color: palette.text }]}>No requests received</Text><Text style={[styles.emptyCopy, { color: palette.muted }]}>New requests will appear here.</Text></Card> : null}
    {requestCategory === "sent" ? visibleOutgoingRequests.map((request) => <Card key={request.id} style={styles.requestCard}><View style={styles.requestRow}><Pressable accessibilityRole="button" accessibilityLabel={`View ${request.name} profile`} onPress={() => router.push({ pathname: "/contact/[id]", params: { id: request.id } })}><Avatar name={request.name} tint={request.tint} uri={request.avatarUri} stockAvatarId={request.stockAvatarId} isOnline={request.isOnline} /></Pressable><View style={styles.personCopy}><Text style={[styles.personName, { color: palette.text }]}>{request.name}</Text><Text style={[styles.personMeta, { color: palette.muted }]}>{request.uniqueId} · {request.institution}</Text><Text style={[styles.sentLabel, { color: palette.success }]}>Pending</Text></View><Pressable accessibilityRole="button" accessibilityLabel={`Cancel request to ${request.name}`} disabled={cancellingId === request.id} onPress={() => { void cancelByContactId(request.id); }} style={[styles.cancelAction, { borderColor: palette.border, opacity: cancellingId === request.id ? .55 : 1 }]}><Text style={[styles.cancelActionText, { color: palette.error }]}>{cancellingId === request.id ? "Canceling…" : "Cancel"}</Text></Pressable></View></Card>) : null}
    {requestCategory === "sent" && visibleOutgoingRequests.length === 0 ? <Card style={styles.emptyCard}><Text style={[styles.emptyTitle, { color: palette.text }]}>No requests sent</Text><Text style={[styles.emptyCopy, { color: palette.muted }]}>Requests you send appear here until they are answered.</Text></Card> : null}
    </>}
  </ScrollView></StuTorScreen>;
}

const styles = StyleSheet.create({
  scroll: { padding: 20, paddingTop: 11, paddingBottom: 14, gap: 12 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  kicker: { fontSize: 10, letterSpacing: 1.1, fontWeight: "900" },
  title: { fontSize: 26, lineHeight: 31, letterSpacing: -0.7, fontWeight: "900", marginTop: 2 },
  searchCard: { gap: 8, padding: 12 },
  searchRow: { height: 44, borderRadius: 14, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 7, borderWidth: 1 },
  searchInput: { flex: 1, fontSize: 14, fontWeight: "700" },
  searchAction: { fontSize: 13, fontWeight: "900" },
  searchFeedback: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  searchFeedbackText: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: "700" },
  gamificationCard: { flexDirection: "row", alignItems: "center", gap: 9, padding: 12, borderWidth: 1 },
  gamificationIcon: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  gamificationCopy: { flex: 1, gap: 2 },
  gamificationEyebrow: { fontSize: 9, fontWeight: "900", letterSpacing: 1 },
  gamificationTitle: { fontSize: 15, fontWeight: "900" },
  gamificationHint: { fontSize: 10, lineHeight: 14, fontWeight: "600" },
  connectionError: { fontSize: 12, lineHeight: 17, fontWeight: "700" },
  requestError: { fontSize: 12, lineHeight: 17, fontWeight: "700", paddingLeft: 50 },
  sentLabel: { fontSize: 12, lineHeight: 17, fontWeight: "900" },
  searchedBanner: { marginHorizontal: -1, marginTop: -1, borderTopLeftRadius: 17, borderTopRightRadius: 17, overflow: "hidden" },
  cancelAction: { minHeight: 38, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 13 },
  cancelActionText: { fontSize: 12, fontWeight: "900" },
  requestCard: { flexDirection: "column", gap: 6, padding: 12 },
  requestRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  personCopy: { flex: 1, gap: 3 },
  personName: { fontSize: 15, fontWeight: "900" },
  personMeta: { fontSize: 12, fontWeight: "600" },
  roundAction: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  people: { gap: 8 },
  peopleTablet: { flexDirection: "row", flexWrap: "wrap", alignItems: "stretch" },
  filterRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  filterChip: { minHeight: 34, paddingHorizontal: 13, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  filterText: { fontSize: 12, fontWeight: "900" },
  personCard: { gap: 6, padding: 13 },
  personCardTablet: { flexBasis: "46%", flexGrow: 1, maxWidth: "49%" },
  personTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  rolePill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  rolePillText: { fontSize: 10, fontWeight: "900", textTransform: "uppercase", letterSpacing: 0.5 },
  institution: { fontSize: 12, fontWeight: "600", marginBottom: 5 },
  connectedActions: { flexDirection: "row", gap: 8 },
  connected: { flex: 1, minHeight: 40, borderRadius: 13, alignItems: "center", justifyContent: "center", gap: 6, flexDirection: "row" },
  connectedText: { fontSize: 13, fontWeight: "900" },
  messageAction: { minHeight: 40, borderRadius: 13, paddingHorizontal: 13, alignItems: "center", justifyContent: "center", gap: 5, flexDirection: "row" },
  messageActionText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  emptyCard: { alignItems: "flex-start", gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: "900" },
  emptyCopy: { fontSize: 12, lineHeight: 18, fontWeight: "600" },
  emptyAction: { minHeight: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 13, marginTop: 3 },
  emptyActionText: { fontSize: 12, fontWeight: "900" },
});
