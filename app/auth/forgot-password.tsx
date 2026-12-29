import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { AppIcon, Card, PrimaryButton, StuTorScreen, useStuTorPalette } from "@/components/stutor-ui";
import { sendPasswordReset } from "@/lib/firebase-client";

export default function ForgotPasswordScreen() {
  const palette = useStuTorPalette();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const submit = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes("@")) {
      setError("Email format is incorrect. Enter the email address you use for StuTor.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await sendPasswordReset(normalizedEmail);
      setSent(true);
    } catch (reason) {
      const code = (reason as { code?: string }).code;
      setError(code === "auth/invalid-email" ? "That email address is not valid." : "We could not send the reset email. Check the address and try again.");
    } finally {
      setBusy(false);
    }
  };

  return <StuTorScreen>
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back to login" style={styles.backButton}>
          <AppIcon name="arrow-back" color={palette.muted} size={20} />
          <Text style={[styles.backText, { color: palette.muted }]}>Back to login</Text>
        </Pressable>
        <View style={[styles.brandMark, { backgroundColor: palette.accent }]}>
          <AppIcon name={sent ? "mark-email-read" : "lock-reset"} color="#FFFFFF" size={28} />
        </View>
        <Text style={[styles.eyebrow, { color: palette.accent }]}>ACCOUNT RECOVERY</Text>
        <Card style={styles.card}>
          <Text style={[styles.title, { color: palette.text }]}>{sent ? "Check your inbox" : "Reset your password"}</Text>
          <Text style={[styles.subtitle, { color: palette.muted }]}>{sent ? "Check your inbox for a secure Firebase password reset link. Check spam or promotions if you do not see it." : "Enter your verified StuTor email and we’ll send a secure Firebase reset link."}</Text>
          {sent ? <View style={[styles.successBox, { backgroundColor: palette.success + "18", borderColor: palette.success + "44" }]}><AppIcon name="check-circle" color={palette.success} size={20} /><Text style={[styles.successText, { color: palette.text }]}>Open the email, follow the link, and return here to log in with your new password.</Text></View> : <>
            <Text style={[styles.fieldLabel, { color: palette.muted }]}>EMAIL ADDRESS</Text>
            <TextInput value={email} onChangeText={(value) => { setEmail(value); setError(""); }} onSubmitEditing={() => void submit()} placeholder="you@example.com" placeholderTextColor={palette.muted} keyboardType="email-address" autoCapitalize="none" autoComplete="email" returnKeyType="send" style={[styles.input, { backgroundColor: palette.cardAlt, borderColor: error ? palette.error : palette.border, color: palette.text }]} />
            {error ? <View style={[styles.errorBox, { backgroundColor: palette.error + "16", borderColor: palette.error + "44" }]}><AppIcon name="error-outline" color={palette.error} size={17} /><Text style={[styles.errorText, { color: palette.error }]}>{error}</Text></View> : null}
            <PrimaryButton label={busy ? "Sending reset email…" : "Send reset email"} icon={busy ? undefined : "mail-outline"} loading={busy} onPress={() => void submit()} />
          </>}
          <Pressable onPress={() => router.replace("/welcome")} style={styles.loginLink} accessibilityRole="button" accessibilityLabel="Return to login"><Text style={[styles.loginLinkText, { color: palette.accent }]}>Return to login</Text></Pressable>
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  </StuTorScreen>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: "center", padding: 22, gap: 13 },
  backButton: { flexDirection: "row", alignItems: "center", gap: 7, alignSelf: "flex-start", paddingVertical: 8 },
  backText: { fontSize: 13, fontWeight: "800" },
  brandMark: { alignSelf: "center", width: 64, height: 64, borderRadius: 22, alignItems: "center", justifyContent: "center", marginTop: 12 },
  eyebrow: { textAlign: "center", fontSize: 11, fontWeight: "900", letterSpacing: 1.4 },
  card: { padding: 22, gap: 14, borderRadius: 28 },
  title: { fontSize: 27, lineHeight: 32, fontWeight: "900", textAlign: "center" },
  subtitle: { fontSize: 14, lineHeight: 21, fontWeight: "600", textAlign: "center" },
  fieldLabel: { fontSize: 11, fontWeight: "900", letterSpacing: 1 },
  input: { height: 53, borderRadius: 16, borderWidth: 1, paddingHorizontal: 15, fontSize: 15, fontWeight: "600" },
  errorBox: { flexDirection: "row", alignItems: "flex-start", gap: 8, borderWidth: 1, borderRadius: 13, paddingHorizontal: 11, paddingVertical: 9 },
  errorText: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: "800" },
  successBox: { flexDirection: "row", alignItems: "flex-start", gap: 9, borderWidth: 1, borderRadius: 14, padding: 12 },
  successText: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: "700" },
  loginLink: { alignSelf: "center", paddingVertical: 5 },
  loginLinkText: { fontSize: 13, fontWeight: "900" },
});
