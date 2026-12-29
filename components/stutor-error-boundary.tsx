import { Component, type ErrorInfo, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

type Props = { children: ReactNode };
type State = { error: Error | null };

/**
 * Keeps one broken route or provider render from blanking the whole app.
 * The first action retries in-place; a full reload remains available if the
 * same subtree fails again.
 */
export class StuTorErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Keep diagnostics available without exposing the stack to users.
    console.error("StuTor render error", error, info.componentStack);
  }

  retry = () => {
    this.setState({ error: null });
  };

  reload = () => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.location.reload();
      return;
    }
    this.retry();
  };

  render() {
    const { error } = this.state;
    if (!error) return <>{this.props.children}</>;

    return (
      <View style={styles.screen} accessibilityRole="alert">
        <View style={styles.card}>
          <Text style={styles.eyebrow}>STUTOR</Text>
          <Text style={styles.title}>We’re getting things ready again</Text>
          <Text style={styles.body}>A temporary problem interrupted this screen. Your saved account and messages are still safe.</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Try loading StuTor again" onPress={this.retry} style={styles.primary}>
            <Text style={styles.primaryText}>Try again</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Reload StuTor" onPress={this.reload} style={styles.secondary}>
            <Text style={styles.secondaryText}>Reload app</Text>
          </Pressable>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: "100%", alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: "#F4F7FB" },
  card: { width: "100%", maxWidth: 420, padding: 24, borderRadius: 24, borderWidth: 1, borderColor: "#D9E1EC", backgroundColor: "#FFFFFF", shadowColor: "#10233F", shadowOpacity: 0.12, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 5 },
  eyebrow: { color: "#5B6EE1", fontSize: 11, fontWeight: "900", letterSpacing: 1.6 },
  title: { marginTop: 8, color: "#10233F", fontSize: 24, lineHeight: 30, fontWeight: "900" },
  body: { marginTop: 10, color: "#53647B", fontSize: 14, lineHeight: 21, fontWeight: "600" },
  primary: { minHeight: 48, marginTop: 20, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: "#5B6EE1" },
  primaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" },
  secondary: { minHeight: 44, marginTop: 10, borderRadius: 14, borderWidth: 1, borderColor: "#D9E1EC", alignItems: "center", justifyContent: "center" },
  secondaryText: { color: "#53647B", fontSize: 13, fontWeight: "900" },
});
