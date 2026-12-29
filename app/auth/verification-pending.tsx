import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { AppIcon, Card, PrimaryButton, StuTorScreen, useStuTorPalette } from "@/components/stutor-ui";
import { trackVerificationEvent } from "@/lib/analytics";
import { getCurrentFirebaseUserEmail, refreshCurrentFirebaseUserVerification, resendCurrentFirebaseUserVerification, RESEND_VERIFICATION_COOLDOWN_SECONDS, setPendingVerificationHandoffActive, setRegistrationFlowActive, signOutFromFirebase } from "@/lib/firebase-client";

export default function VerificationPendingScreen() {
  const palette = useStuTorPalette();
  const { email: rawEmail, rateLimited: rawRateLimited, emailSent: rawEmailSent } = useLocalSearchParams<{ email?: string; rateLimited?: string; emailSent?: string }>();
  const routeEmail = Array.isArray(rawEmail) ? rawEmail[0] : rawEmail;
  const email = routeEmail || getCurrentFirebaseUserEmail();
  const rateLimited = rawRateLimited === "1" || rawRateLimited === "true";
  const emailSent = rawEmailSent === "1" || (rawEmailSent !== "0" && !rateLimited);
  const [verified, setVerified] = useState(false);
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [cooldown, setCooldown] = useState(rateLimited ? RESEND_VERIFICATION_COOLDOWN_SECONDS : 0);
  const [notice, setNotice] = useState<string | null>(null);
  const checkingRef = useRef(false);
  const verifiedEventTrackedRef = useRef(false);

  const refreshStatus = useCallback(async (showFeedback = true) => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    try {
      const isVerified = await refreshCurrentFirebaseUserVerification();
      setVerified(isVerified);
      if (isVerified) {
        if (!verifiedEventTrackedRef.current) {
          trackVerificationEvent("verification_email_verified", { source: "pending_screen" });
          verifiedEventTrackedRef.current = true;
        }
        setNotice("Your email is verified. Continue to login when you are ready.");
      } else if (showFeedback) {
        setNotice("Not verified yet. Open the newest email link, then check again.");
      }
    } catch {
      if (showFeedback) setNotice("We could not refresh the status right now. Check your connection and try again.");
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    setRegistrationFlowActive(true);
    setPendingVerificationHandoffActive(true);
    void refreshStatus(false);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshStatus(false);
    });
    if (Platform.OS === "web" && typeof document !== "undefined") {
      const refreshWhenVisible = () => {
        if (document.visibilityState === "visible") void refreshStatus(false);
      };
      document.addEventListener("visibilitychange", refreshWhenVisible);
      window.addEventListener("focus", refreshWhenVisible);
      return () => {
        subscription.remove();
        document.removeEventListener("visibilitychange", refreshWhenVisible);
        window.removeEventListener("focus", refreshWhenVisible);
      };
    }
    return () => subscription.remove();
  }, [refreshStatus]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const resend = async () => {
    if (resending || cooldown > 0) return;
    setResending(true);
    trackVerificationEvent("verification_email_resend_attempt", { outcome: "started" });
    try {
      await resendCurrentFirebaseUserVerification();
      trackVerificationEvent("verification_email_resend_attempt", { outcome: "sent" });
      setCooldown(RESEND_VERIFICATION_COOLDOWN_SECONDS);
      setNotice("A fresh verification email was sent. Use the newest message only.");
    } catch (error) {
      const code = String((error as { code?: string })?.code || "");
      if (error instanceof Error && error.message === "email-already-verified") {
        setVerified(true);
        setNotice("Your email is already verified. Continue to login when you are ready.");
      } else if (code === "auth/too-many-requests") {
        trackVerificationEvent("verification_email_resend_attempt", { outcome: "rate_limited" });
        setCooldown(RESEND_VERIFICATION_COOLDOWN_SECONDS);
        setNotice("Firebase is temporarily limiting verification emails. Wait a few minutes before trying again.");
      } else {
        trackVerificationEvent("verification_email_resend_attempt", { outcome: "failed" });
        setNotice("We could not send the email. Check your connection and try again.");
      }
    } finally {
      setResending(false);
    }
  };

  const continueToLogin = async () => {
    if (leaving || resending || checking) return;
    setLeaving(true);
    try {
      await signOutFromFirebase();
      setRegistrationFlowActive(false);
      router.replace("/welcome");
    } catch {
      setNotice("We could not finish signing out. Please try again.");
    } finally {
      setLeaving(false);
    }
  };

  return <StuTorScreen><ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled"><View style={styles.screen}>
    <View style={[styles.brandMark, { backgroundColor: palette.accent }]}><AppIcon name={verified ? "verified" : "email"} size={30} color="#FFFFFF" /></View>
    <Text style={[styles.eyebrow, { color: palette.accent }]}>{verified ? "EMAIL CONFIRMED" : "ONE LAST STEP"}</Text>
    <Card style={styles.card}>
      <View style={[styles.statusIcon, { backgroundColor: (verified ? palette.success : palette.accent) + "18" }]}><AppIcon name={verified ? "check-circle" : "mail-outline"} size={46} color={verified ? palette.success : palette.accent} /></View>
      <Text style={[styles.title, { color: palette.text }]}>{verified ? "Your email is verified" : "Check your email to verify"}</Text>
      <Text style={[styles.subtitle, { color: palette.muted }]}>{verified ? "Your StuTor account is ready. Continue to login when you choose." : "Please verify your email before logging in. Open the newest verification message and tap its link."}</Text>
      {email ? <View style={[styles.emailBox, { backgroundColor: palette.accentSoft }]}><AppIcon name="email" size={18} color={palette.accent} /><Text selectable style={[styles.emailText, { color: palette.text }]}>{email}</Text></View> : null}
      {!verified && emailSent ? <View style={[styles.sentNotice, { backgroundColor: palette.success + "18" }]}><AppIcon name="check-circle" size={18} color={palette.success} /><Text style={[styles.sentNoticeText, { color: palette.success }]}>Verification email sent. Please check your inbox.</Text></View> : null}
      {!verified ? <Pressable accessibilityRole="button" accessibilityLabel="Go to login" onPress={() => { void continueToLogin(); }} disabled={leaving || resending || checking} style={[styles.loginButton, { borderColor: palette.border, opacity: leaving || resending || checking ? 0.55 : 1 }]}><AppIcon name="login" size={18} color={palette.accent} /><Text style={[styles.loginButtonText, { color: palette.accent }]}>{leaving ? "Signing out…" : "Go to login"}</Text></Pressable> : null}
      {!verified ? <View style={styles.steps}>
        <View style={[styles.step, { backgroundColor: palette.accentSoft }]}><View style={[styles.stepNumber, { backgroundColor: palette.accent }]}><Text style={styles.stepNumberText}>1</Text></View><Text style={[styles.stepText, { color: palette.text }]}>Open the newest StuTor verification email.</Text></View>
        <View style={[styles.step, { backgroundColor: palette.accentSoft }]}><View style={[styles.stepNumber, { backgroundColor: palette.accent }]}><Text style={styles.stepNumberText}>2</Text></View><Text style={[styles.stepText, { color: palette.text }]}>Tap the verification link once, then return to this screen.</Text></View>
        <View style={[styles.step, { backgroundColor: palette.accentSoft }]}><View style={[styles.stepNumber, { backgroundColor: palette.accent }]}><Text style={styles.stepNumberText}>3</Text></View><Text style={[styles.stepText, { color: palette.text }]}>Check your status here before logging in.</Text></View>
      </View> : null}
      {rateLimited && !verified ? <Text style={[styles.rateLimit, { color: palette.warning }]}>Firebase is limiting email delivery right now. Wait a few minutes before requesting another link.</Text> : null}
      {notice ? <Text accessibilityRole="alert" style={[styles.notice, { color: verified ? palette.success : palette.muted }]}>{notice}</Text> : null}
      {checking ? <ActivityIndicator size="small" color={palette.accent} /> : null}
      {!verified ? <>
        <PrimaryButton label={checking ? "Checking…" : "I verified my email — check status"} icon="refresh" onPress={() => { void refreshStatus(true); }} disabled={checking || resending || leaving} />
        <Pressable accessibilityRole="button" accessibilityLabel={cooldown > 0 ? `Resend verification available in ${cooldown} seconds` : "Resend verification email"} onPress={() => { void resend(); }} disabled={resending || cooldown > 0 || checking} style={[styles.resendButton, { borderColor: palette.border, opacity: resending || cooldown > 0 ? 0.55 : 1 }]}>
          <AppIcon name="refresh" size={18} color={palette.accent} />
          <Text style={[styles.resendText, { color: palette.accent }]}>{resending ? "Sending a new email…" : cooldown > 0 ? `Resend available in ${cooldown}s` : "Resend verification email"}</Text>
        </Pressable>
      </> : <PrimaryButton label={leaving ? "Signing out…" : "Continue to login"} icon="login" onPress={() => { void continueToLogin(); }} disabled={leaving} />}
    </Card>
    <Text style={[styles.footerHint, { color: palette.muted }]}>Your account stays signed out of learning features until your email is verified and you log in.</Text>
  </View></ScrollView></StuTorScreen>;
}

const styles = StyleSheet.create({
  scrollContent: { flexGrow: 1, paddingBottom: 28 },
  screen: { flexGrow: 1, justifyContent: "center", padding: 22, gap: 12 },
  brandMark: { alignSelf: "center", width: 64, height: 64, borderRadius: 22, alignItems: "center", justifyContent: "center", marginBottom: 2 },
  eyebrow: { textAlign: "center", fontSize: 11, fontWeight: "900", letterSpacing: 1.4 },
  card: { width: "100%", maxWidth: 560, alignSelf: "center", padding: 24, alignItems: "center", gap: 15, borderRadius: 28 },
  statusIcon: { width: 84, height: 84, borderRadius: 42, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 25, lineHeight: 31, fontWeight: "900", textAlign: "center" },
  subtitle: { fontSize: 14, lineHeight: 21, fontWeight: "600", textAlign: "center" },
  emailBox: { width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, borderRadius: 14, padding: 12 },
  emailText: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: "900", textAlign: "center" },
  steps: { width: "100%", gap: 8, marginTop: 2 },
  step: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, padding: 11 },
  stepNumber: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  stepNumberText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  stepText: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: "700" },
  rateLimit: { fontSize: 12, lineHeight: 18, fontWeight: "800", textAlign: "center" },
  notice: { fontSize: 12, lineHeight: 18, fontWeight: "700", textAlign: "center" },
  sentNotice: { width: "100%", minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
  sentNoticeText: { flexShrink: 1, fontSize: 13, lineHeight: 18, fontWeight: "900", textAlign: "center" },
  resendButton: { width: "100%", minHeight: 46, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  resendText: { flexShrink: 1, fontSize: 13, fontWeight: "900", textAlign: "center" },
  loginButton: { width: "100%", minHeight: 46, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  loginButtonText: { fontSize: 13, fontWeight: "900", textAlign: "center" },
  footerHint: { maxWidth: 520, alignSelf: "center", textAlign: "center", fontSize: 11, lineHeight: 16, fontWeight: "700" },
});
