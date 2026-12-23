import React, { useState } from "react";
import { SafeAreaView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";

type Mode = "parent" | "baby" | "child";

export default function App() {
  const [mode, setMode] = useState<Mode>("parent");

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.title}>Look After Your Kids</Text>
        <Text style={styles.sub}>Hard-isolated family, infant, and school safety platform</Text>
      </View>

      <View style={styles.switchRow}>
        {(["parent", "baby", "child"] as Mode[]).map((m) => (
          <TouchableOpacity key={m} style={[styles.modeBtn, mode === m && styles.modeActive]} onPress={() => setMode(m)}>
            <Text style={[styles.modeText, mode === m && styles.modeTextActive]}>
              {m === "parent" ? "Parent" : m === "baby" ? "Baby Mode" : "Child Safe"}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView style={styles.body}>
        {mode === "parent" && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Family Safety Overview</Text>
            <Text style={styles.text}>Separates Child-Initiated SOS (Critical Red) from AI/Sensor Risk Alerts (Amber). School bus GPS adapter status: awaiting_authorized_credentials.</Text>
          </View>
        )}
        {mode === "baby" && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Baby / Infant Nursery Hub (0-3 yrs)</Text>
            <Text style={styles.text}>Local-edge monitoring only: raw video and audio never leave your home network. Includes feeding, diaper, and nap logs with non-medical routine nudges.</Text>
          </View>
        )}
        {mode === "child" && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Child Safe Space</Text>
            <Text style={styles.text}>Transparent sharing indicator visible to the child. One-Touch SOS alerts parents and school safeguarding officer. Childline India: 1098.</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f6f8fb" },
  header: { backgroundColor: "#1e3a5f", padding: 16 },
  title: { color: "#fff", fontSize: 18, fontWeight: "700" },
  sub: { color: "#dbeafe", fontSize: 12, marginTop: 2 },
  switchRow: { flexDirection: "row", padding: 12, gap: 8 },
  modeBtn: { flex: 1, paddingVertical: 10, borderRadius: 8, backgroundColor: "#e2e8f0", alignItems: "center" },
  modeActive: { backgroundColor: "#1e3a5f" },
  modeText: { color: "#334155", fontWeight: "600", fontSize: 13 },
  modeTextActive: { color: "#fff" },
  body: { flex: 1, paddingHorizontal: 16 },
  card: { backgroundColor: "#fff", borderRadius: 12, padding: 16, borderWidth: 1, borderColor: "#e2e8f0" },
  cardTitle: { fontSize: 16, fontWeight: "700", marginBottom: 8, color: "#0f172a" },
  text: { fontSize: 14, color: "#334155", lineHeight: 20 },
});
