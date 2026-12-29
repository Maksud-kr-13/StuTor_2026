import type { Ref } from "react";
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance} from "react-native";

import { AppIcon, useStuTorPalette } from "@/components/stutor-ui";

type Palette = ReturnType<typeof useStuTorPalette>;

export function SecurityField({ label, value, onChangeText, placeholder, secureTextEntry, keyboardType = "default", inputRef, returnKeyType = "done", onSubmitEditing }: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  secureTextEntry?: boolean;
  keyboardType?: "default" | "phone-pad";
  inputRef?: Ref<TextInputInstance>;
  returnKeyType?: "next" | "done";
  onSubmitEditing?: () => void;
}) {
  const palette = useStuTorPalette();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: palette.muted }]}>{label}</Text>
      <TextInput
        ref={inputRef}
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={palette.muted}
        secureTextEntry={secureTextEntry}
        keyboardType={keyboardType}
        autoCapitalize="none"
        returnKeyType={returnKeyType}
        onSubmitEditing={onSubmitEditing}
        style={[styles.input, { color: palette.text, backgroundColor: palette.card, borderColor: palette.border }]}
      />
    </View>
  );
}

export function SecurityStatus({ type, text }: { type: "error" | "success"; text: string }) {
  const palette = useStuTorPalette();
  const color = type === "error" ? palette.error : palette.success;
  return (
    <View accessibilityLiveRegion="polite" style={[styles.status, { backgroundColor: color + "18" }]}>
      <AppIcon name={type === "error" ? "error-outline" : "check-circle"} color={color} size={17} />
      <Text style={[styles.statusText, { color }]}>{text}</Text>
    </View>
  );
}

export function SecurityPrimaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  const palette = useStuTorPalette();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.button, { backgroundColor: palette.accent, opacity: disabled ? 0.55 : pressed ? 0.82 : 1 }]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export function AccountDeveloperCredit() {
  const palette = useStuTorPalette();
  return (
    <View style={[styles.credit, { borderTopColor: palette.border }]}>
      <Text style={[styles.creditLabel, { color: palette.muted }]}>DEVELOPED BY</Text>
      <Text style={[styles.creditName, { color: palette.muted }]}>Maksud Khan Rafi</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 7 },
  label: { fontSize: 10, fontWeight: "900", letterSpacing: 1 },
  input: { height: 50, borderWidth: 1, borderRadius: 14, paddingHorizontal: 13, fontSize: 14, fontWeight: "600" },
  status: { borderRadius: 12, padding: 10, flexDirection: "row", alignItems: "center", gap: 8 },
  statusText: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: "800" },
  button: { minHeight: 46, borderRadius: 14, alignItems: "center", justifyContent: "center", paddingHorizontal: 14 },
  buttonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
  credit: { alignItems: "center", borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 13, marginTop: "auto", gap: 3 },
  creditLabel: { fontSize: 8, fontWeight: "900", letterSpacing: 1.5 },
  creditName: { fontSize: 10, fontWeight: "700" },
});
