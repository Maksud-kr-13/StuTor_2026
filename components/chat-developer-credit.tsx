import { StyleSheet, Text, View } from "react-native";

import { useStuTorPalette } from "@/components/stutor-ui";

export function ChatDeveloperCredit() {
  const palette = useStuTorPalette();

  return (
    <View style={[styles.credit, { borderTopColor: palette.border }]} accessibilityLabel="Developed by Maksud Khan Rafi">
      <Text style={[styles.label, { color: palette.muted }]}>DEVELOPED BY</Text>
      <Text style={[styles.name, { color: palette.muted }]}>Maksud Khan Rafi</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  credit: {
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 13,
    marginTop: "auto",
    marginBottom: 0,
    gap: 3,
  },
  label: { fontSize: 8, fontWeight: "900", letterSpacing: 1.5 },
  name: { fontSize: 10, fontWeight: "700" },
});
