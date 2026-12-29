import { router, useLocalSearchParams } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { AppIcon, Card, PrimaryButton, StuTorScreen, useStuTorPalette } from "@/components/stutor-ui";

export default function AccountExistsScreen() {
  const palette = useStuTorPalette();
  const { email: rawEmail } = useLocalSearchParams<{ email?: string }>();
  const email = Array.isArray(rawEmail) ? rawEmail[0] : rawEmail;

  return <StuTorScreen><View style={styles.screen}>
    <View style={[styles.brandMark, { backgroundColor: palette.accent }]}><AppIcon name="person" size={30} color="#FFFFFF" /></View>
    <Text style={[styles.eyebrow, { color: palette.accent }]}>ACCOUNT FOUND</Text>
    <Card style={styles.card}>
      <View style={[styles.statusIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="info" size={46} color={palette.accent} /></View>
      <Text style={[styles.title, { color: palette.text }]}>This email already has a StuTor account</Text>
      <Text style={[styles.subtitle, { color: palette.muted }]}>We didn’t create a duplicate account. Sign in with your existing password to continue.</Text>
      {email ? <View style={[styles.emailBox, { backgroundColor: palette.accentSoft }]}><AppIcon name="email" size={18} color={palette.accent} /><Text selectable style={[styles.emailText, { color: palette.text }]}>{email}</Text></View> : null}
      <PrimaryButton label="Go to login" icon="login" onPress={() => router.replace("/welcome")} />
      <Pressable accessibilityRole="button" onPress={() => router.replace("/auth/register-wizard")}><Text style={[styles.secondaryLink, { color: palette.accent }]}>Use a different email</Text></Pressable>
    </Card>
  </View></StuTorScreen>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: "center", padding: 22, gap: 12 },
  brandMark: { alignSelf: "center", width: 64, height: 64, borderRadius: 22, alignItems: "center", justifyContent: "center", marginBottom: 2 },
  eyebrow: { textAlign: "center", fontSize: 11, fontWeight: "900", letterSpacing: 1.4 },
  card: { width: "100%", maxWidth: 560, alignSelf: "center", padding: 24, alignItems: "center", gap: 15, borderRadius: 28 },
  statusIcon: { width: 84, height: 84, borderRadius: 42, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 24, lineHeight: 30, fontWeight: "900", textAlign: "center" },
  subtitle: { fontSize: 14, lineHeight: 21, fontWeight: "600", textAlign: "center" },
  emailBox: { width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, borderRadius: 14, padding: 12 },
  emailText: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: "900", textAlign: "center" },
  secondaryLink: { fontSize: 13, fontWeight: "900", paddingVertical: 6 },
});
