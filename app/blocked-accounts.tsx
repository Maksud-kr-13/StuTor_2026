import { router, useLocalSearchParams } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { AppIcon, Card, IconButton, StuTorScreen, useStuTorPalette } from "@/components/stutor-ui";
import { useStuTor } from "@/lib/stutor-state";

export default function BlockedAccountsScreen() {
  const palette = useStuTorPalette();
  const { returnToSettings } = useLocalSearchParams<{ returnToSettings?: string }>();
  const { blockedAccounts, unblockAccount } = useStuTor();
  const accounts = blockedAccounts.filter((account) => account.direction !== "blockedBy");

  return (
    <StuTorScreen>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <IconButton icon="arrow-back" label="Back to privacy" onPress={() => returnToSettings === "1" && router.canGoBack() ? router.back() : router.replace("/privacy")} />
          <View style={styles.headerCopy}>
            <Text style={[styles.eyebrow, { color: palette.accent }]}>PRIVACY & SECURITY</Text>
            <Text style={[styles.title, { color: palette.text }]}>Blocked accounts</Text>
            <Text style={[styles.subtitle, { color: palette.muted }]}>Manage the people you have blocked.</Text>
          </View>
        </View>

        <Card style={[styles.briefCard, { backgroundColor: palette.accentSoft, borderColor: palette.accent + "55" }]}>
          <View style={[styles.briefIcon, { backgroundColor: palette.card }]}><AppIcon name="shield" color={palette.accent} size={22} /></View>
          <View style={styles.briefCopy}>
            <Text style={[styles.briefTitle, { color: palette.text }]}>Your safety comes first</Text>
            <Text style={[styles.briefText, { color: palette.muted }]}>Blocked accounts cannot send you messages or connection requests. Their online status and profile photo stay hidden for both people until you unblock them.</Text>
          </View>
        </Card>

        <Text style={[styles.sectionLabel, { color: palette.muted }]}>BLOCKED ACCOUNTS · {accounts.length}</Text>
        {accounts.length ? <View style={styles.list}>{accounts.map((account) => <Card key={account.uniqueId} style={[styles.accountRow, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><View style={[styles.accountIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="block" color={palette.accent} size={20} /></View><View style={styles.accountCopy}><Text style={[styles.accountName, { color: palette.text }]}>{account.name}</Text><Text style={[styles.accountMeta, { color: palette.muted }]}>{account.uniqueId} · {account.role === "tutor" ? "Tutor" : "Student"}</Text></View><Pressable accessibilityRole="button" accessibilityLabel={`Unblock ${account.name}`} onPress={() => { void unblockAccount(account.uniqueId); }} style={({ pressed }) => [styles.unblockButton, { borderColor: palette.border, opacity: pressed ? .65 : 1 }]}><Text style={[styles.unblockText, { color: palette.accent }]}>Unblock</Text></Pressable></Card>)}</View> : <Card style={[styles.emptyCard, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><AppIcon name="verified-user" color={palette.accent} size={24} /><Text style={[styles.emptyTitle, { color: palette.text }]}>No blocked accounts</Text><Text style={[styles.emptyText, { color: palette.muted }]}>When you block someone from their public profile, they will appear here.</Text></Card>}
      </ScrollView>
    </StuTorScreen>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, padding: 20, paddingBottom: 38, gap: 14 },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12, marginBottom: 4 },
  headerCopy: { flex: 1, gap: 4 },
  eyebrow: { fontSize: 10, fontWeight: "900", letterSpacing: 1.2 },
  title: { fontSize: 27, lineHeight: 33, fontWeight: "900" },
  subtitle: { fontSize: 13, lineHeight: 19, fontWeight: "600" },
  briefCard: { borderWidth: 1, borderRadius: 20, padding: 14, flexDirection: "row", gap: 11 },
  briefIcon: { width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  briefCopy: { flex: 1, gap: 5 },
  briefTitle: { fontSize: 14, fontWeight: "900" },
  briefText: { fontSize: 12, lineHeight: 18, fontWeight: "600" },
  sectionLabel: { fontSize: 10, fontWeight: "900", letterSpacing: 1.1, marginTop: 5 },
  list: { gap: 10 },
  accountRow: { minHeight: 72, padding: 12, borderWidth: 1, borderRadius: 18, flexDirection: "row", alignItems: "center", gap: 11 },
  accountIcon: { width: 40, height: 40, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  accountCopy: { flex: 1, gap: 3 },
  accountName: { fontSize: 14, fontWeight: "900" },
  accountMeta: { fontSize: 11, fontWeight: "700" },
  unblockButton: { minHeight: 35, borderWidth: 1, borderRadius: 11, paddingHorizontal: 11, alignItems: "center", justifyContent: "center" },
  unblockText: { fontSize: 11, fontWeight: "900" },
  emptyCard: { borderWidth: 1, borderRadius: 18, padding: 22, alignItems: "center", gap: 8 },
  emptyTitle: { fontSize: 15, fontWeight: "900" },
  emptyText: { fontSize: 12, lineHeight: 18, fontWeight: "600", textAlign: "center" },
});
