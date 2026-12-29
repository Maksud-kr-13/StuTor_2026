import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import Animated, { Easing, FadeInDown } from "react-native-reanimated";
import { ActivityIndicator, Alert, Image, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
  type ScrollViewInstance,
  type TextInputInstance,
} from "react-native";

import { AppIcon, Avatar, Card, PrimaryButton, StuTorScreen, useStuTorPalette } from "@/components/stutor-ui";
import { useFocusedInputReveal } from "@/hooks/use-focused-input-reveal";
import { deleteUser } from "firebase/auth";
import { isFirebaseQuotaError, isUsernameAvailable, persistPendingVerificationHandoff, registerOrResumeWithEmail, reserveUsername, saveProfileForFirebaseUser, sendPasswordReset, sendVerificationEmailForUser, setRegistrationFlowActive, signOutFromFirebase } from "@/lib/firebase-client";
import { trackVerificationEvent } from "@/lib/analytics";
import { createUniqueId, type StuTorRole } from "@/lib/stutor-utils";
import { normalizeUsername } from "@/lib/stutor-utils";
import { limitNicknameLength, MAX_NICKNAME_LENGTH } from "@/lib/profile-name";
import { isValidRegistrationPhone, normalizeRegistrationPhone, registrationPhoneWarning, REGISTRATION_PHONE_DIGITS, REGISTRATION_PHONE_PLACEHOLDER } from "@/lib/registration-phone";

const cities = ["Dhaka", "Rajshahi", "Chittagong", "Sylhet", "Khulna", "Barisal", "Rangpur", "Mymensingh", "Comilla"];
const interests = ["Study skills", "Coding", "Languages", "Math", "Design", "Business", "Exam prep", "Public speaking", "Research", "Creative writing"];
const classes = Array.from({ length: 12 }, (_, index) => String(index + 1));

type Form = { fullName: string; nickname: string; location: string; phone: string; institution: string; subjectArea: string; interests: string[]; classLevel: string; section: string; roll: string; username: string; email: string; password: string; confirmPassword: string; avatarUri?: string };
const initialForm: Form = { fullName: "", nickname: "", location: "", phone: "", institution: "", subjectArea: "", interests: [], classLevel: "", section: "", roll: "", username: "", email: "", password: "", confirmPassword: "" };

export default function RegisterWizard() {
  const palette = useStuTorPalette();
  const { width: windowWidth } = useWindowDimensions();
  const isTablet = windowWidth >= 700;
  const registrationScrollRef = useRef<ScrollViewInstance | null>(null);
  const fullNameInputRef = useRef<TextInputInstance>(null);
  const nicknameInputRef = useRef<TextInputInstance>(null);
  const phoneInputRef = useRef<TextInputInstance>(null);
  const institutionInputRef = useRef<TextInputInstance>(null);
  const subjectAreaInputRef = useRef<TextInputInstance>(null);
  const sectionInputRef = useRef<TextInputInstance>(null);
  const rollInputRef = useRef<TextInputInstance>(null);
  const usernameInputRef = useRef<TextInputInstance>(null);
  const emailInputRef = useRef<TextInputInstance>(null);
  const passwordInputRef = useRef<TextInputInstance>(null);
  const confirmPasswordInputRef = useRef<TextInputInstance>(null);
  const onRegistrationInputFocus = useFocusedInputReveal(registrationScrollRef);
  const [step, setStep] = useState(0);
  const [role, setRole] = useState<StuTorRole | null>(null);
  const [form, setForm] = useState<Form>(initialForm);
  const [busy, setBusy] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [registrationError, setRegistrationError] = useState<string | null>(null);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [registrationStage, setRegistrationStage] = useState("ready");
  const [registrationNeedsPasswordReset, setRegistrationNeedsPasswordReset] = useState(false);
  const [passwordResetBusy, setPasswordResetBusy] = useState(false);
  const [usernameAvailable, setUsernameAvailable] = useState<boolean | null>(null);
  const [usernameChecking, setUsernameChecking] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const update = <K extends keyof Form>(key: K, value: Form[K]) => setForm((current) => ({ ...current, [key]: value }));
  const updateNickname = (value: string) => setForm((current) => ({ ...current, nickname: limitNicknameLength(value) }));
  const isStudent = role === "student" || role === "both";
  const emailValid = /^\S+@\S+\.\S+$/.test(form.email.trim());
  const phoneValid = isValidRegistrationPhone(form.phone);
  const username = normalizeUsername(form.username);
  const passwordScore = [form.password.length >= 8, /[A-Z]/.test(form.password), /\d/.test(form.password), /[^A-Za-z0-9]/.test(form.password)].filter(Boolean).length;
  const passwordStrength = passwordScore <= 1 ? "Weak" : passwordScore === 2 ? "Fair" : passwordScore === 3 ? "Good" : "Strong";
  useEffect(() => {
    if (step !== 3 || username.length < 3 || username.length > 16) { setUsernameAvailable(null); setUsernameChecking(false); return; }
    let cancelled = false;
    setUsernameChecking(true);
    const timer = setTimeout(() => { void isUsernameAvailable(username).then((available) => { if (!cancelled) { setUsernameAvailable(available); setUsernameChecking(false); } }).catch(() => { if (!cancelled) { setUsernameAvailable(null); setUsernameChecking(false); } }); }, 350);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [step, username]);
  useEffect(() => {
    if (Platform.OS === "web") return;
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const show = Keyboard.addListener(showEvent, (event) => setKeyboardHeight(event.endCoordinates?.height || 0));
    const hide = Keyboard.addListener(hideEvent, () => setKeyboardHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const canContinue = useMemo(() => {
    if (step === 0) return Boolean(role);
    if (step === 1) return Boolean(form.fullName.trim() && form.nickname.trim() && form.location && phoneValid);
    if (step === 2) return Boolean(form.institution.trim() && form.subjectArea.trim() && (!isStudent || form.classLevel));
    return Boolean(username && usernameAvailable === true && emailValid && form.password.length >= 6 && form.password === form.confirmPassword);
  }, [step, form, phoneValid, isStudent, username, usernameAvailable, emailValid, role]);

  const next = () => {
    if (!canContinue) {
      if (step === 1) setPhoneTouched(true);
      return Alert.alert("Complete this step", step === 0 ? "Choose Student or Tutor to continue." : step === 1 ? "Add your full name, nickname, city, and an exactly 11-digit phone number." : step === 2 ? "Add institution, subject area, and class for student roles." : "Choose an available username, valid email, and matching passwords.");
    }
    setStep((current) => Math.min(3, current + 1));
  };
  const finish = async () => {
    if (!isValidRegistrationPhone(form.phone)) {
      setPhoneTouched(true);
      setStep(1);
      Alert.alert("Phone number required", "Enter exactly 11 digits.");
      return;
    }
    if (!canContinue) return next();
    setBusy(true);
    setRegistrationError(null);
    setRegistrationNeedsPasswordReset(false);
    setRegistrationFlowActive(true);
    setRegistrationStage("creating Firebase account");
    let currentRegistrationStage = "creating Firebase account";
    let createdUser: Awaited<ReturnType<typeof registerOrResumeWithEmail>>["credential"]["user"] | undefined;
    let createdThisAttempt = false;
    let profilePersisted = false;
    let verificationBlocked = false;
    try {
      const registration = await registerOrResumeWithEmail(form.email, form.password);
      const credential = registration.credential;
      createdThisAttempt = registration.created;
      createdUser = credential.user;
      if (registration.existingProfile) {
        if (!credential.user.emailVerified) {
          currentRegistrationStage = "sending verification email";
          setRegistrationStage(currentRegistrationStage);
          try {
            await sendVerificationEmailForUser(credential.user);
          } catch (error) {
            if ((error as { code?: string }).code === "auth/too-many-requests") verificationBlocked = true;
            else throw error;
          }
          await persistPendingVerificationHandoff(credential.user);
          trackVerificationEvent("verification_email_sent", { outcome: verificationBlocked ? "rate_limited" : "sent" });
          router.replace({ pathname: "/auth/verification-pending", params: { email: credential.user.email || form.email.trim(), rateLimited: verificationBlocked ? "1" : "0", emailSent: verificationBlocked ? "0" : "1" } });
          return;
        }
        setRegistrationFlowActive(false);
        await signOutFromFirebase();
        router.replace({ pathname: "/auth/account-exists", params: { email: credential.user.email || form.email.trim() } });
        return;
      }
      currentRegistrationStage = "sending verification email";
      setRegistrationStage(currentRegistrationStage);
      if (!credential.user.emailVerified) {
        try {
          await sendVerificationEmailForUser(credential.user);
        } catch (error) {
          if ((error as { code?: string }).code === "auth/too-many-requests") verificationBlocked = true;
          else throw error;
        }
      }
      currentRegistrationStage = "reserving username";
      setRegistrationStage(currentRegistrationStage);
      const usernameAvailable = await reserveUsername(username, credential.user.uid);
      if (!usernameAvailable) {
        if (createdThisAttempt) await deleteUser(credential.user);
        throw new Error("username-taken");
      }
      currentRegistrationStage = "saving profile";
      setRegistrationStage(currentRegistrationStage);
      const profile = { name: form.fullName.trim(), fullName: form.fullName.trim(), nickname: limitNicknameLength(form.nickname.trim()), email: form.email.trim().toLowerCase(), username: `@${username}`, phone: form.phone, location: form.location, role: role!, uniqueId: createUniqueId(role!), institution: form.institution.trim(), major: form.subjectArea.trim(), subjectArea: form.subjectArea.trim(), interests: form.interests, classLevel: isStudent ? form.classLevel : null, section: isStudent ? form.section.trim() : undefined, roll: isStudent ? form.roll.trim() : undefined, avatarUri: form.avatarUri };
      await saveProfileForFirebaseUser(profile, credential.user.uid);
      profilePersisted = true;
      await persistPendingVerificationHandoff(credential.user);
      trackVerificationEvent("verification_email_sent", { outcome: verificationBlocked ? "rate_limited" : "sent" });
      router.replace({
        pathname: "/auth/verification-pending",
        params: { email: form.email.trim(), rateLimited: verificationBlocked ? "1" : "0", emailSent: verificationBlocked ? "0" : "1" },
      });
    } catch (error) {
      setRegistrationFlowActive(false);
      const code = String((error as { code?: string }).code || "");
      const existingEmail = code === "auth/email-already-in-use";
      const message = error instanceof Error && error.message === "username-taken" ? "That username is already taken. Choose another handle." : isFirebaseQuotaError(error) ? "Firebase's daily registration quota has been reached. Wait for the quota to reset or upgrade the Firebase plan, then try again." : code.includes("invalid-credential") || code.includes("wrong-password") ? "Email already exists, but the password does not match it. Use the original password or send a password reset email." : code.includes("email-already-in-use") ? "Email already exists and already has a completed StuTor profile. Sign in instead." : code.includes("permission-denied") ? `Firebase denied the ${currentRegistrationStage} step. Check the deployed Firestore rules for this project.` : code.includes("network-request-failed") ? `Network error while ${currentRegistrationStage}. Check your connection and try again.` : code.includes("invalid-action-code") || code.includes("unauthorized-continue-uri") ? "Firebase email verification is not configured for this app URL." : code.includes("weak-password") ? "Choose a stronger password." : error instanceof Error && error.message ? `${error.message} (${currentRegistrationStage})` : `Registration failed during ${currentRegistrationStage}. Check your connection and try again.`;
      setRegistrationNeedsPasswordReset(code.includes("invalid-credential") || code.includes("wrong-password"));
      if (createdUser && createdThisAttempt && error instanceof Error && error.message === "username-taken" && !profilePersisted) await deleteUser(createdUser).catch(() => undefined);
      setRegistrationError(message);
      Alert.alert(existingEmail ? "Email already exists" : "Could not create account", message);
    } finally { setBusy(false); }
  };
  const pickAvatar = async () => { const result = await ImagePicker.launchImageLibraryAsync({ allowsEditing: true, aspect: [1, 1], quality: 0.75 }); if (!result.canceled) update("avatarUri", result.assets[0].uri); };
  const toggleInterest = (interest: string) => update("interests", form.interests.includes(interest) ? form.interests.filter((item) => item !== interest) : form.interests.length < 2 ? [...form.interests, interest] : form.interests);
  const resetRegistrationPassword = async () => {
    if (!emailValid || passwordResetBusy) return;
    setPasswordResetBusy(true);
    try {
      await sendPasswordReset(form.email);
      setRegistrationError("Password reset email sent. Set a new password, then submit registration again.");
      setRegistrationNeedsPasswordReset(false);
    } catch {
      setRegistrationError("Could not send the password reset email. Check the email address and try again.");
    } finally {
      setPasswordResetBusy(false);
    }
  };

  return <StuTorScreen><KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={Platform.OS === "ios" ? 12 : 0} style={styles.flex}><ScrollView ref={registrationScrollRef} contentContainerStyle={[styles.scroll, isTablet && styles.scrollTablet, { paddingBottom: Math.max(180, keyboardHeight + 120) }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}><View style={styles.formFrame}><View style={styles.header}><Pressable onPress={() => step === 0 ? router.back() : setStep((current) => current - 1)}><Text style={[styles.back, { color: palette.accent }]}>‹ Back</Text></Pressable><Text style={[styles.headerTitle, { color: palette.text }]}>Create account</Text><Text style={[styles.stepCount, { color: palette.muted }]}>{step === 0 ? "Start" : `${step}/3`}</Text></View>{step > 0 ? <View style={styles.progress}>{["01 Personal", "02 Academic", "03 Account"].map((label, index) => <View key={label} style={styles.progressItem}><View style={[styles.progressLine, { backgroundColor: index < step ? palette.accent : palette.border }]} /><Text style={[styles.progressLabel, { color: index + 1 <= step ? palette.accent : palette.muted }]}>{index + 1 < step ? "✓ " : ""}{label}</Text></View>)}</View> : null}
    <Animated.View key={`registration-step-${step}`} entering={FadeInDown.duration(520).easing(Easing.out(Easing.cubic))}>
    {step === 0 ? <Card style={styles.card}><Text style={[styles.title, { color: palette.text }]}>Who are you joining as?</Text><Text style={[styles.subtitle, { color: palette.muted }]}>Choose your role first. You can complete the rest of your profile next.</Text><View style={styles.roleChoices}>{(["student", "tutor"] as StuTorRole[]).map((value) => <Pressable key={value} onPress={() => setRole(value)} style={({ pressed }) => [styles.roleCard, { borderColor: role === value ? palette.accent : palette.border, backgroundColor: role === value ? palette.accentSoft : palette.card, opacity: pressed ? 0.78 : 1 }]}><AppIcon name={value === "student" ? "school" : "person"} size={28} color={role === value ? palette.accent : palette.muted} /><Text style={[styles.roleTitle, { color: palette.text }]}>{value === "student" ? "Student" : "Tutor"}</Text><Text style={[styles.roleHint, { color: palette.muted }]}>{value === "student" ? "Learn, practice, and connect" : "Teach, guide, and support"}</Text></Pressable>)}</View></Card> : null}
    {step === 1 ? <Card style={styles.card}><Text style={[styles.title, { color: palette.text }]}>Personal details</Text><Text style={[styles.subtitle, { color: palette.muted }]}>Add your full name and preferred nickname, then tell us where you learn and how to reach you.</Text><Pressable onPress={pickAvatar} style={styles.avatarRow}><Avatar name={form.fullName || "Your name"} tint={palette.accent} uri={form.avatarUri} size={64} /><Text style={[styles.avatarText, { color: palette.text }]}>Add profile photo</Text><AppIcon name="add-a-photo" size={20} color={palette.accent} /></Pressable><Text style={[styles.fieldLabel, { color: palette.muted }]}>FULL NAME</Text><TextInput ref={fullNameInputRef} onFocus={onRegistrationInputFocus} value={form.fullName} onChangeText={(value) => update("fullName", value)} placeholder="Full name" autoComplete="name" returnKeyType="next" onSubmitEditing={() => nicknameInputRef.current?.focus()} placeholderTextColor={palette.muted} style={[styles.input, { color: palette.text, backgroundColor: palette.card, borderColor: palette.border }]} /><Text style={[styles.fieldLabel, { color: palette.muted }]}>NICKNAME · SHOWN ON HOME</Text><TextInput ref={nicknameInputRef} onFocus={onRegistrationInputFocus} value={form.nickname} onChangeText={updateNickname} placeholder="Nickname" autoComplete="nickname" returnKeyType="next" onSubmitEditing={() => phoneInputRef.current?.focus()} placeholderTextColor={palette.muted} maxLength={MAX_NICKNAME_LENGTH} autoCapitalize="words" style={[styles.input, { color: palette.text, backgroundColor: palette.card, borderColor: palette.border }]} /><Text style={[styles.statusText, { color: palette.muted }]}>Only your nickname appears in the Home greeting · up to 12 characters.</Text><Text style={[styles.label, { color: palette.muted }]}>CITY</Text><View style={styles.chips}>{cities.map((city) => <Pressable key={city} onPress={() => update("location", city)} style={[styles.chip, { borderColor: palette.border, backgroundColor: form.location === city ? palette.accentSoft : palette.card }]}><Text style={{ color: form.location === city ? palette.accent : palette.text }}>{city}</Text></Pressable>)}</View><Text style={[styles.fieldLabel, { color: palette.muted }]}>PHONE NUMBER</Text><TextInput ref={phoneInputRef} onFocus={onRegistrationInputFocus}
        value={form.phone}
        onChangeText={(value) => update("phone", normalizeRegistrationPhone(value))}
        placeholder={REGISTRATION_PHONE_PLACEHOLDER}
        maxLength={REGISTRATION_PHONE_DIGITS}
        autoComplete="tel"
        returnKeyType="done"
        onSubmitEditing={() => { Keyboard.dismiss(); next(); }}
        onBlur={() => setPhoneTouched(true)}
        accessibilityLabel="Phone number"
        accessibilityHint="Enter exactly 11 digits."
        placeholderTextColor={palette.muted}
        keyboardType="phone-pad"
        style={[styles.input, { color: palette.text, backgroundColor: palette.card, borderColor: phoneTouched && !phoneValid ? palette.error : palette.border }]}
      />{phoneTouched && !phoneValid ? <Text style={[styles.error, { color: palette.error }]}>{registrationPhoneWarning(form.phone)}</Text> : null}</Card> : null}
    {step === 2 ? <Card style={styles.card}><Text style={[styles.title, { color: palette.text }]}>Academic details</Text><Text style={[styles.subtitle, { color: palette.muted }]}>Your academic context helps us personalize StuTor for you.</Text><Text style={[styles.fieldLabel, { color: palette.muted }]}>INSTITUTION</Text><TextInput ref={institutionInputRef} onFocus={onRegistrationInputFocus} value={form.institution} onChangeText={(value) => update("institution", value)} placeholder="Institution" returnKeyType="next" onSubmitEditing={() => subjectAreaInputRef.current?.focus()} placeholderTextColor={palette.muted} style={[styles.input, { color: palette.text, backgroundColor: palette.card, borderColor: palette.border }]} /><Text style={[styles.fieldLabel, { color: palette.muted }]}>SUBJECT AREA</Text><TextInput ref={subjectAreaInputRef} onFocus={onRegistrationInputFocus} value={form.subjectArea} onChangeText={(value) => update("subjectArea", value)} placeholder="Subject area" returnKeyType="done" onSubmitEditing={() => { Keyboard.dismiss(); next(); }} placeholderTextColor={palette.muted} style={[styles.input, { color: palette.text, backgroundColor: palette.card, borderColor: palette.border }]} /><Text style={[styles.label, { color: palette.muted }]}>INTERESTS · {form.interests.length}/2</Text><View style={styles.chips}>{interests.map((interest) => <Pressable key={interest} onPress={() => toggleInterest(interest)} style={[styles.chip, { borderColor: palette.border, backgroundColor: form.interests.includes(interest) ? palette.accentSoft : palette.card }]}><Text style={{ color: form.interests.includes(interest) ? palette.accent : palette.text }}>{interest}</Text></Pressable>)}</View>{isStudent ? <><Text style={[styles.label, { color: palette.muted }]}>CLASS / GRADE</Text><View style={styles.chips}>{classes.map((value) => <Pressable key={value} onPress={() => update("classLevel", value)} style={[styles.classChip, { borderColor: palette.border, backgroundColor: form.classLevel === value ? palette.accentSoft : palette.card }]}><Text style={{ color: form.classLevel === value ? palette.accent : palette.text }}>{value}</Text></Pressable>)}</View><View style={styles.split}><View style={styles.halfField}><Text style={[styles.fieldLabel, { color: palette.muted }]}>SECTION</Text><TextInput ref={sectionInputRef} onFocus={onRegistrationInputFocus} value={form.section} onChangeText={(value) => update("section", value)} placeholder="Section" returnKeyType="next" onSubmitEditing={() => rollInputRef.current?.focus()} placeholderTextColor={palette.muted} style={[styles.input, styles.half, { color: palette.text, backgroundColor: palette.card, borderColor: palette.border }]} /></View><View style={styles.halfField}><Text style={[styles.fieldLabel, { color: palette.muted }]}>ROLL</Text><TextInput ref={rollInputRef} onFocus={onRegistrationInputFocus} value={form.roll} onChangeText={(value) => update("roll", value)} placeholder="Roll" returnKeyType="done" onSubmitEditing={() => { Keyboard.dismiss(); next(); }} placeholderTextColor={palette.muted} style={[styles.input, styles.half, { color: palette.text, backgroundColor: palette.card, borderColor: palette.border }]} /></View></View></> : null}</Card> : null}
    {step === 3 ? <Card style={styles.card}><Text style={[styles.title, { color: palette.text }]}>Account credentials</Text><Text style={[styles.subtitle, { color: palette.muted }]}>Your Firebase account uses email/password. We will send a verification link before you can log in.</Text><View style={[styles.liveTip, { backgroundColor: palette.accentSoft }]}><AppIcon name="security" size={18} color={palette.accent} /><Text style={[styles.liveTipText, { color: palette.text }]}>Live checks keep your account secure and prevent setup surprises.</Text></View><Text style={[styles.fieldLabel, { color: palette.muted }]}>USERNAME · MAX 16 CHARACTERS</Text><View style={styles.inputRow}><TextInput ref={usernameInputRef} onFocus={onRegistrationInputFocus} value={form.username} onChangeText={(value) => update("username", normalizeUsername(value))} autoCapitalize="none" autoCorrect={false} autoComplete="username" returnKeyType="next" onSubmitEditing={() => emailInputRef.current?.focus()} placeholder="Username handle · max 16" placeholderTextColor={palette.muted} style={[styles.input, styles.rowInput, { color: palette.text, backgroundColor: palette.card, borderColor: usernameAvailable === false ? palette.error : palette.border }]} />{usernameChecking ? <Text style={[styles.statusText, { color: palette.muted }]}>…</Text> : username.length >= 3 ? <AppIcon name={usernameAvailable ? "check-circle" : "cancel"} size={22} color={usernameAvailable ? palette.success : palette.error} /> : null}</View>{username.length > 0 ? <Text style={[styles.statusText, { color: usernameAvailable === true ? palette.success : palette.error }]}>{username.length}/16 · {usernameChecking ? "Checking…" : usernameAvailable === true ? "Available" : "Not available"}</Text> : null}<Text style={[styles.fieldLabel, { color: palette.muted }]}>EMAIL ADDRESS</Text><TextInput ref={emailInputRef} onFocus={onRegistrationInputFocus} value={form.email} onChangeText={(value) => update("email", value)} autoCapitalize="none" autoCorrect={false} autoComplete="email" returnKeyType="next" onSubmitEditing={() => passwordInputRef.current?.focus()} keyboardType="email-address" placeholder="Email address" placeholderTextColor={palette.muted} style={[styles.input, { color: palette.text, backgroundColor: palette.card, borderColor: emailValid || !form.email ? palette.border : palette.error }]} />{form.email.length > 0 ? <Text style={[styles.statusText, { color: emailValid ? palette.success : palette.error }]}>{emailValid ? "Email format looks good" : "Enter a valid email address"}</Text> : null}<Text style={[styles.fieldLabel, { color: palette.muted }]}>PASSWORD</Text><View style={styles.inputRow}><TextInput ref={passwordInputRef} onFocus={onRegistrationInputFocus} value={form.password} onChangeText={(value) => update("password", value)} secureTextEntry={!showPassword} autoCorrect={false} autoComplete="password-new" returnKeyType="next" onSubmitEditing={() => confirmPasswordInputRef.current?.focus()} placeholder="Password (6+ characters)" placeholderTextColor={palette.muted} style={[styles.input, styles.rowInput, { color: palette.text, backgroundColor: palette.card, borderColor: palette.border }]} /><Pressable onPress={() => setShowPassword((value) => !value)}><AppIcon name={showPassword ? "visibility-off" : "visibility"} size={22} color={palette.muted} /></Pressable></View>{form.password.length > 0 ? <View style={styles.strengthWrap}><View style={styles.strengthBars}>{[0, 1, 2, 3].map((bar) => <View key={bar} style={[styles.strengthBar, { backgroundColor: bar < passwordScore ? (passwordScore <= 1 ? palette.error : passwordScore === 2 ? palette.warning : palette.success) : palette.border }]} />)}</View><Text style={[styles.strengthText, { color: passwordScore <= 1 ? palette.error : passwordScore === 2 ? palette.warning : palette.success }]}>{passwordStrength} password · {form.password.length >= 6 ? "minimum length met" : "use at least 6 characters"}</Text></View> : null}<Text style={[styles.fieldLabel, { color: palette.muted }]}>CONFIRM PASSWORD</Text><View style={styles.inputRow}><TextInput ref={confirmPasswordInputRef} onFocus={onRegistrationInputFocus} value={form.confirmPassword} onChangeText={(value) => update("confirmPassword", value)} secureTextEntry={!showConfirmPassword} autoCorrect={false} autoComplete="password-new" returnKeyType="done" onSubmitEditing={() => { Keyboard.dismiss(); void finish(); }} placeholder="Confirm password" placeholderTextColor={palette.muted} style={[styles.input, styles.rowInput, { color: palette.text, backgroundColor: palette.card, borderColor: form.confirmPassword && form.password !== form.confirmPassword ? palette.error : palette.border }]} /><Pressable onPress={() => setShowConfirmPassword((value) => !value)}><AppIcon name={showConfirmPassword ? "visibility-off" : "visibility"} size={22} color={palette.muted} /></Pressable></View>{form.confirmPassword.length > 0 ? <View style={styles.matchStatus}><AppIcon name={form.password === form.confirmPassword ? "check-circle" : "cancel"} size={18} color={form.password === form.confirmPassword ? palette.success : palette.error} /><Text style={[styles.statusText, { color: form.password === form.confirmPassword ? palette.success : palette.error }]}>{form.password === form.confirmPassword ? "Passwords match" : "Passwords do not match"}</Text></View> : <Text style={[styles.statusText, { color: palette.muted }]}>Re-enter your password to confirm it.</Text>}</Card> : null}
    <View style={styles.footer}>{step === 3 && registrationError ? <View style={{ borderRadius: 14, padding: 12, backgroundColor: palette.error + "16", borderWidth: 1, borderColor: palette.error + "44" }}><Text style={{ color: palette.error, fontSize: 12, lineHeight: 17, fontWeight: "800" }}>{registrationError}</Text>{registrationNeedsPasswordReset ? <Pressable onPress={resetRegistrationPassword} disabled={passwordResetBusy} style={{ marginTop: 8 }}><Text style={{ color: palette.accent, fontSize: 12, fontWeight: "900" }}>{passwordResetBusy ? "Sending password reset…" : "Send password reset email"}</Text></Pressable> : null}</View> : null}<PrimaryButton label={step === 3 ? (busy ? "Creating account…" : "Complete registration") : "Continue"} icon="arrow-forward" onPress={step === 3 ? finish : next} disabled={busy} /></View>
    </Animated.View></View>
  </ScrollView></KeyboardAvoidingView></StuTorScreen>;
}

  const styles = StyleSheet.create({ flex: { flex: 1 }, scroll: { flexGrow: 1, justifyContent: "flex-start", padding: 20, paddingTop: 28, paddingBottom: 180, gap: 16 }, scrollTablet: { paddingHorizontal: 32, paddingTop: 40 }, formFrame: { width: "100%", maxWidth: 760, alignSelf: "center" }, header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 8 }, back: { fontSize: 15, fontWeight: "900" }, headerTitle: { fontSize: 20, fontWeight: "900" }, stepCount: { fontWeight: "800" }, progress: { flexDirection: "row", gap: 8 }, progressItem: { flex: 1, gap: 6 }, progressLine: { height: 4, borderRadius: 4 }, progressLabel: { fontSize: 10, fontWeight: "900" }, card: { width: "100%", padding: 18, gap: 13 }, title: { fontSize: 24, fontWeight: "900" }, subtitle: { fontSize: 14, lineHeight: 20, fontWeight: "600" }, liveTip: { flexDirection: "row", alignItems: "center", gap: 9, borderRadius: 14, padding: 11 }, liveTipText: { flex: 1, fontSize: 12, lineHeight: 16, fontWeight: "700" }, matchStatus: { flexDirection: "row", alignItems: "center", gap: 7 }, avatarRow: { flexDirection: "row", alignItems: "center", gap: 12 }, avatarText: { flex: 1, fontWeight: "800" }, fieldLabel: { fontSize: 11, fontWeight: "900", letterSpacing: 1 }, halfField: { flex: 1, gap: 6 }, confirmScreen: { flex: 1, justifyContent: "center", padding: 24 }, confirmCard: { padding: 24, alignItems: "center", gap: 16 }, confirmIcon: { height: 76, width: 76, borderRadius: 38, alignItems: "center", justifyContent: "center" }, confirmHint: { fontSize: 13, lineHeight: 19, textAlign: "center", fontWeight: "600" }, confirmLink: { fontSize: 13, fontWeight: "900" }, verificationToast: { position: "absolute", top: 24, left: 20, right: 20, zIndex: 2, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12, flexDirection: "row", alignItems: "center", gap: 8 }, verificationToastText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800", flex: 1 }, input: { minHeight: 52, borderWidth: 1, borderRadius: 16, paddingHorizontal: 15, fontSize: 15, fontWeight: "600" }, inputRow: { flexDirection: "row", alignItems: "center", gap: 10 }, strengthWrap: { gap: 5 }, strengthBars: { flexDirection: "row", gap: 5 }, strengthBar: { flex: 1, height: 5, borderRadius: 5 }, strengthText: { fontSize: 11, fontWeight: "900" }, rowInput: { flex: 1 }, statusText: { fontSize: 12, fontWeight: "800" }, label: { fontSize: 11, fontWeight: "900", letterSpacing: 1 }, chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 }, chip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9 }, classChip: { borderWidth: 1, borderRadius: 12, width: 42, paddingVertical: 9, alignItems: "center" }, roleRow: { flexDirection: "row", gap: 8 }, roleChoices: { flexDirection: "row", gap: 10 }, roleCard: { flex: 1, minHeight: 150, borderWidth: 1, borderRadius: 18, padding: 14, gap: 10, justifyContent: "center" }, roleTitle: { fontSize: 17, fontWeight: "900" }, roleHint: { fontSize: 12, lineHeight: 17, fontWeight: "600" }, split: { flexDirection: "row", gap: 10 }, half: { flex: 1 }, error: { fontSize: 12, fontWeight: "800" }, footer: { width: "100%", marginTop: 8 } });
