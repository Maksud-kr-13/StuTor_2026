import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";

import { applyEmailVerificationCode } from "@/lib/firebase-client";
import { trackVerificationEvent } from "@/lib/analytics";
import { AppIcon, Card, PrimaryButton, StuTorScreen, useStuTorPalette } from "@/components/stutor-ui";

type VerificationStatus = "loading" | "success" | "error";

export default function VerifiedScreen() {
  const palette = useStuTorPalette();
  const { oobCode } = useLocalSearchParams<{ oobCode?: string }>();
  const [status, setStatus] = useState<VerificationStatus>(oobCode ? "loading" : "error");
  const [errorKind, setErrorKind] = useState<"expired" | "invalid" | "generic">(oobCode ? "generic" : "invalid");

  useEffect(() => {
    if (!oobCode) return;
    void applyEmailVerificationCode(oobCode).then(() => { trackVerificationEvent("verification_email_verified", { source: "email_link" }); setStatus("success"); }).catch((error) => {
      const code = String((error as { code?: string })?.code || "");
      setErrorKind(code.includes("expired-action-code") ? "expired" : code.includes("invalid-action-code") ? "invalid" : "generic");
      setStatus("error");
    });
  }, [oobCode]);

  useEffect(() => {
    if (status !== "success") return;
    const timer = setTimeout(() => router.replace("/welcome"), 2600);
    return () => clearTimeout(timer);
  }, [status]);

  const success = status === "success";
  const loading = status === "loading";

  const errorCopy = errorKind === "expired" ? "This link has expired. Return to registration to send a fresh verification email, then open the newest message only once." : errorKind === "invalid" ? "This link is invalid or has already been used. Return to registration and request a fresh verification email." : "The link may be expired, already used, or opened from an older email. Request a fresh email and try again.";

  return <StuTorScreen><ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled"><View style={styles.screen}>
    <View style={[styles.brandMark, { backgroundColor: palette.accent }]}><AppIcon name={success ? "verified" : loading ? "mail-outline" : "error-outline"} size={30} color="#FFFFFF" /></View>
    <Text style={[styles.eyebrow, { color: palette.accent }]}>{loading ? "SECURE CHECK" : success ? "ACCOUNT READY" : "LINK ISSUE"}</Text>
    <Card style={styles.card}>
      {loading ? <ActivityIndicator size="large" color={palette.accent} /> : success ? <Animated.View entering={ZoomIn.duration(500)} style={[styles.statusIcon, { backgroundColor: palette.success + "18" }]}><AppIcon name="check-circle" size={48} color={palette.success} /></Animated.View> : <View style={[styles.statusIcon, { backgroundColor: palette.error + "18" }]}><AppIcon name="error-outline" size={48} color={palette.error} /></View>}
      <Text style={[styles.title, { color: palette.text }]}>{loading ? "Confirming your email" : success ? "Your email is verified" : "This verification link needs attention"}</Text>
      <Text style={[styles.subtitle, { color: palette.muted }]}>{loading ? "We are securely confirming the link with Firebase. This usually takes a moment." : success ? "Nice work — your StuTor account is ready for a secure sign in." : errorCopy}</Text>
      {success ? <View style={styles.nextSteps}><View style={[styles.step, { backgroundColor: palette.accentSoft }]}><View style={[styles.stepDot, { backgroundColor: palette.accent }]}><Text style={styles.stepNumber}>1</Text></View><View style={styles.stepCopy}><Text style={[styles.stepTitle, { color: palette.text }]}>Return to StuTor</Text><Text style={[styles.stepText, { color: palette.muted }]}>Use the same email and password you registered with.</Text></View></View><View style={[styles.step, { backgroundColor: palette.accentSoft }]}><View style={[styles.stepDot, { backgroundColor: palette.accent }]}><Text style={styles.stepNumber}>2</Text></View><View style={styles.stepCopy}><Text style={[styles.stepTitle, { color: palette.text }]}>Start learning</Text><Text style={[styles.stepText, { color: palette.muted }]}>Your profile, connections, messages, and schedule are waiting.</Text></View></View></View> : null}
      {!loading ? <PrimaryButton label={success ? "Continue to login" : "Back to registration"} icon="arrow-forward" onPress={() => router.replace(success ? "/welcome" : "/auth/register-wizard")} /> : null}
      {!loading ? <Pressable onPress={() => router.replace("/welcome")}><Text style={[styles.secondaryLink, { color: palette.accent }]}>{success ? "I’ll log in later" : "Go to login"}</Text></Pressable> : null}
    </Card>
    {success ? <Animated.Text entering={FadeIn.delay(500).duration(350)} style={[styles.footerHint, { color: palette.muted }]}>Verified successfully · Redirecting to login… · Protected by Firebase Authentication</Animated.Text> : null}
  </View></ScrollView></StuTorScreen>;
}

const styles = StyleSheet.create({ scrollContent: { flexGrow: 1, paddingBottom: 28 }, screen: { flexGrow: 1, justifyContent: "center", padding: 22, gap: 12 }, brandMark: { alignSelf: "center", width: 64, height: 64, borderRadius: 22, alignItems: "center", justifyContent: "center", marginBottom: 2 }, eyebrow: { textAlign: "center", fontSize: 11, fontWeight: "900", letterSpacing: 1.4 }, card: { padding: 24, alignItems: "center", gap: 15, borderRadius: 28 }, statusIcon: { width: 88, height: 88, borderRadius: 44, alignItems: "center", justifyContent: "center" }, title: { fontSize: 26, lineHeight: 32, fontWeight: "900", textAlign: "center" }, subtitle: { fontSize: 14, lineHeight: 21, fontWeight: "600", textAlign: "center" }, nextSteps: { width: "100%", gap: 9, marginTop: 2 }, step: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 16, padding: 11 }, stepDot: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" }, stepNumber: { color: "#FFFFFF", fontWeight: "900" }, stepCopy: { flex: 1, gap: 2 }, stepTitle: { fontSize: 13, fontWeight: "900" }, stepText: { fontSize: 11, lineHeight: 15, fontWeight: "600" }, secondaryLink: { fontSize: 13, fontWeight: "900", paddingVertical: 4 }, footerHint: { textAlign: "center", fontSize: 11, fontWeight: "700" } });
