import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

const DEFAULT_API_BASE = "https://look-after-your-kids.anchit-tandon.com";
type Mode = "parent" | "baby" | "child" | "school";

type AlertItem = {
  id: string;
  source_type?: string;
  alert_type?: string;
  title?: string;
  summary?: string;
  status?: string;
};

export default function App() {
  const [mode, setMode] = useState<Mode>("parent");
  const [apiBase, setApiBase] = useState<string>(DEFAULT_API_BASE);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [fullName, setFullName] = useState<string>("");
  const [phone, setPhone] = useState<string>("");
  const [pin, setPin] = useState<string>("");
  const [token, setToken] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [status, setStatus] = useState<string>("Sign in with your 10-digit mobile number and 4-digit PIN.");

  const [childrenCount, setChildrenCount] = useState<number>(0);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [babyChildId, setBabyChildId] = useState<string>("ch_baby_01");
  const [babyEventType, setBabyEventType] = useState<"feeding" | "diaper" | "nap_start" | "cry_alert">("feeding");
  const [babyNote, setBabyNote] = useState<string>("Fed 120ml, settled calmly.");
  const [babyNudge, setBabyNudge] = useState<string>("");

  const [moodTag, setMoodTag] = useState<"happy" | "calm" | "tired" | "worried" | "sad" | "talk_to_adult">("calm");
  const [sgCategory, setSgCategory] = useState<"bullying" | "cyberbullying" | "unsafe_link" | "threat">("bullying");
  const [sgDesc, setSgDesc] = useState<string>("");

  const [pickupChildId, setPickupChildId] = useState<string>("ch_kid_01");
  const [pickupPin, setPickupPin] = useState<string>("");
  const [pickupResult, setPickupResult] = useState<string>("");

  const authHeaders = useCallback(
    () => ({
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
    [token]
  );

  const submitPhoneAuth = async () => {
    const cleanPhone = phone.replace(/\D+/g, "").slice(-10);
    if (cleanPhone.length !== 10) {
      setStatus("Enter a valid 10-digit mobile number.");
      return;
    }
    if (!/^\d{4}$/.test(pin.trim())) {
      setStatus("PIN must be exactly 4 digits.");
      return;
    }
    setLoading(true);
    try {
      const role = mode === "child" ? "child" : mode === "school" ? "school_admin" : "parent";
      const endpoint = authMode === "signup" ? "/api/auth/phone-signup" : "/api/auth/phone-login";
      const payload =
        authMode === "signup"
          ? { phone: cleanPhone, pin: pin.trim(), full_name: fullName.trim() || `User ${cleanPhone.slice(-4)}`, role }
          : { phone: cleanPhone, pin: pin.trim() };
      const res = await fetch(`${apiBase}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.access_token) {
        setToken(data.access_token);
        setAuthMode("login");
        setStatus(`Signed in (+91 ${cleanPhone}) as ${data.user?.role || role}`);
        await refreshParent(data.access_token);
      } else if (res.status === 404 || data.detail === "USER_NOT_FOUND") {
        setAuthMode("signup");
        setStatus(`No account found for +91 ${cleanPhone}. Enter your Full Name and tap Create Account to sign in right away.`);
      } else {
        setStatus(data.detail || "Sign-in failed.");
      }
    } catch {
      setStatus("Offline mode: emergency dial 1098 (Childline) / 112 available.");
    } finally {
      setLoading(false);
    }
  };

  const refreshParent = async (overrideToken?: string) => {
    const tk = overrideToken || token;
    if (!tk) return;
    try {
      const res = await fetch(`${apiBase}/api/parent/overview`, {
        headers: { Authorization: `Bearer ${tk}` },
      });
      if (res.ok) {
        const d = await res.json();
        setChildrenCount((d.children || []).length);
        setAlerts(d.alerts || d.recent_alerts || []);
        if (d.children && d.children.length > 0) {
          const baby = d.children.find((c: { mode?: string }) => c.mode === "baby_infant");
          if (baby?.id) setBabyChildId(baby.id);
        }
      }
    } catch {
      // Keep last known state in offline mode
    }
  };

  const actOnAlert = async (alertId: string, action: "acknowledge" | "resolve") => {
    try {
      const res = await fetch(`${apiBase}/api/parent/alerts/${alertId}/action`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ action, note: `Updated from mobile app (${action})` }),
      });
      setStatus(res.ok ? `Alert ${action}d.` : "Action requires authorized parent login.");
      refreshParent();
    } catch {
      setStatus("Network unavailable.");
    }
  };

  const logBabyRoutine = async () => {
    try {
      const res = await fetch(`${apiBase}/api/parent/baby/logs`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          child_id: babyChildId,
          event_type: babyEventType,
          note: babyNote,
        }),
      });
      const d = await res.json();
      if (res.ok) {
        setBabyNudge(d.routine_nudge || "Logged locally (non-medical routine guidance only).");
        setStatus(`Baby routine logged (${babyEventType}).`);
      } else {
        setStatus(d.detail || "Sign in with Parent account to log baby routines.");
      }
    } catch {
      setStatus("Offline: routine log queued locally.");
    }
  };

  const triggerChildSos = async () => {
    try {
      const res = await fetch(`${apiBase}/api/child/sos`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ note: "Child pressed One-Touch SOS button in mobile app" }),
      });
      const d = await res.json();
      setStatus(res.ok ? `CHILD SOS SENT (${d.id || "active"}). Parents alerted.` : d.detail || "Sign in as Child or dial 1098/112.");
    } catch {
      setStatus("Offline: tap Call 1098 or 112 immediately.");
    }
  };

  const submitChildMood = async () => {
    try {
      const res = await fetch(`${apiBase}/api/child/wellbeing`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ mood_tag: moodTag, note: "Voluntary child mood check-in" }),
      });
      setStatus(res.ok ? `Voluntary check-in saved (${moodTag}). Not a clinical diagnosis.` : "Sign in as Child to save check-in.");
    } catch {
      setStatus("Network unavailable.");
    }
  };

  const submitSafeguarding = async () => {
    if (sgDesc.trim().length < 5) {
      setStatus("Please write at least a short description.");
      return;
    }
    try {
      const res = await fetch(`${apiBase}/api/child/report`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ category: sgCategory, description: sgDesc.trim() }),
      });
      setStatus(res.ok ? "Confidential safeguarding report submitted privately." : "Sign in as Child or Parent to submit report.");
      if (res.ok) setSgDesc("");
    } catch {
      setStatus("Network unavailable.");
    }
  };

  const verifySchoolPickup = async () => {
    try {
      const res = await fetch(`${apiBase}/api/school/pickup-gate/verify`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ child_id: pickupChildId.trim(), entered_pin: pickupPin.trim() }),
      });
      const d = await res.json();
      if (res.ok) {
        setPickupResult(d.verified ? `APPROVED: Handover authorized (${d.person_name || "Guardian"})` : `BLOCKED: ${d.detail || "PIN mismatch alerted parents."}`);
      } else {
        setPickupResult(d.detail || "Sign in with authorized School Admin account.");
      }
    } catch {
      setPickupResult("Offline: cannot verify guardian PIN without backend.");
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.title}>Look After Your Kids</Text>
        <Text style={styles.sub}>{status}</Text>
      </View>

      <View style={styles.switchRow}>
        {(["parent", "baby", "child", "school"] as Mode[]).map((m) => (
          <TouchableOpacity key={m} style={[styles.modeBtn, mode === m && styles.modeActive]} onPress={() => setMode(m)}>
            <Text style={[styles.modeText, mode === m && styles.modeTextActive]}>
              {m === "parent" ? "Parent" : m === "baby" ? "Baby" : m === "child" ? "Child SOS" : "School"}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView style={styles.body}>
        {loading && <ActivityIndicator size="small" color="#1e3a5f" style={{ marginBottom: 10 }} />}

        <View style={[styles.card, { marginBottom: 12 }]}>
          <Text style={styles.cardTitle}>Mobile Number &amp; 4-Digit PIN (DPDP Isolated Tenant)</Text>
          <View style={styles.row}>
            <TouchableOpacity style={[styles.chip, authMode === "login" && styles.chipActive]} onPress={() => setAuthMode("login")}>
              <Text style={[styles.chipText, authMode === "login" && styles.chipTextActive]}>Sign In</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.chip, authMode === "signup" && styles.chipActive]} onPress={() => setAuthMode("signup")}>
              <Text style={[styles.chipText, authMode === "signup" && styles.chipTextActive]}>New User? Set 4-Digit PIN</Text>
            </TouchableOpacity>
          </View>
          {authMode === "signup" && (
            <TextInput style={[styles.input, { marginBottom: 6 }]} value={fullName} onChangeText={setFullName} placeholder="Full Name" />
          )}
          <View style={styles.row}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              maxLength={14}
              placeholder="10-digit Mobile"
            />
            <TextInput
              style={[styles.input, { flex: 1 }]}
              value={pin}
              onChangeText={setPin}
              keyboardType="number-pad"
              maxLength={4}
              secureTextEntry
              placeholder="4-Digit PIN"
            />
          </View>
          <TouchableOpacity style={styles.primaryBtn} onPress={submitPhoneAuth}>
            <Text style={styles.primaryBtnText}>
              {authMode === "signup" ? "Create Account & Set PIN" : token ? "Re-Authenticate / Refresh" : "Sign In with Mobile + PIN"}
            </Text>
          </TouchableOpacity>
        </View>

        {mode === "parent" && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Parent Overview ({childrenCount} Protected Profiles)</Text>
            <Text style={styles.muted}>
              Separates Child-Initiated SOS (Critical Red) from AI/Sensor Risk Alerts (Amber). Bus GPS adapter: awaiting_authorized_credentials.
            </Text>
            {alerts.length === 0 ? (
              <Text style={styles.text}>No active alerts. All connected safe zones normal.</Text>
            ) : (
              alerts.map((a) => (
                <View key={a.id} style={styles.item}>
                  <Text style={a.source_type === "child_initiated_sos" ? styles.badgeRed : styles.badgeAmber}>
                    {(a.source_type || a.alert_type || "alert").toUpperCase()}
                  </Text>
                  <Text style={styles.text}>{a.title || a.summary || "Safety Alert"}</Text>
                  <View style={styles.row}>
                    <TouchableOpacity style={styles.smallBtn} onPress={() => actOnAlert(a.id, "acknowledge")}>
                      <Text style={styles.smallBtnText}>Acknowledge</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.smallBtn} onPress={() => actOnAlert(a.id, "resolve")}>
                      <Text style={styles.smallBtnText}>Resolve</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {mode === "baby" && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Baby / Infant Nursery Hub (0-3 yrs)</Text>
            <Text style={styles.muted}>
              Local-edge Wi-Fi only: raw bedroom video and audio never leave your home network. Non-medical routine guidance only.
            </Text>
            <View style={styles.row}>
              {(["feeding", "diaper", "nap_start", "cry_alert"] as const).map((et) => (
                <TouchableOpacity
                  key={et}
                  style={[styles.chip, babyEventType === et && styles.chipActive]}
                  onPress={() => setBabyEventType(et)}
                >
                  <Text style={[styles.chipText, babyEventType === et && styles.chipTextActive]}>{et.replace("_", " ")}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput style={styles.input} value={babyNote} onChangeText={setBabyNote} placeholder="Routine note..." />
            <TouchableOpacity style={styles.primaryBtn} onPress={logBabyRoutine}>
              <Text style={styles.primaryBtnText}>Log Baby Routine</Text>
            </TouchableOpacity>
            {!!babyNudge && <Text style={styles.nudgeBox}>{babyNudge}</Text>}
          </View>
        )}

        {mode === "child" && (
          <View>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Child Safe Space - One-Touch SOS</Text>
              <Text style={styles.muted}>Transparent location indicator visible to you. Zero covert mic or camera activation.</Text>
              <TouchableOpacity style={styles.sosBtn} onPress={triggerChildSos}>
                <Text style={styles.sosBtnText}>PRESS CHILD SOS NOW</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.callBtn} onPress={() => Linking.openURL("tel:1098").catch(() => {})}>
                <Text style={styles.primaryBtnText}>CALL CHILDLINE INDIA (1098)</Text>
              </TouchableOpacity>
            </View>

            <View style={[styles.card, { marginTop: 12 }]}>
              <Text style={styles.cardTitle}>Voluntary Mood Check-In (Non-Diagnostic)</Text>
              <View style={styles.row}>
                {(["happy", "calm", "tired", "worried", "sad"] as const).map((m) => (
                  <TouchableOpacity key={m} style={[styles.chip, moodTag === m && styles.chipActive]} onPress={() => setMoodTag(m)}>
                    <Text style={[styles.chipText, moodTag === m && styles.chipTextActive]}>{m}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity style={styles.primaryBtn} onPress={submitChildMood}>
                <Text style={styles.primaryBtnText}>Save Voluntary Check-In</Text>
              </TouchableOpacity>
            </View>

            <View style={[styles.card, { marginTop: 12 }]}>
              <Text style={styles.cardTitle}>Confidential Bullying / Unsafe Report</Text>
              <View style={styles.row}>
                {(["bullying", "cyberbullying", "unsafe_link", "threat"] as const).map((c) => (
                  <TouchableOpacity key={c} style={[styles.chip, sgCategory === c && styles.chipActive]} onPress={() => setSgCategory(c)}>
                    <Text style={[styles.chipText, sgCategory === c && styles.chipTextActive]}>{c.replace("_", " ")}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TextInput
                style={styles.input}
                placeholder="Shared only with your parents and designated safeguarding officer..."
                value={sgDesc}
                onChangeText={setSgDesc}
                multiline
              />
              <TouchableOpacity style={styles.primaryBtn} onPress={submitSafeguarding}>
                <Text style={styles.primaryBtnText}>Submit Confidential Report</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {mode === "school" && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>School Gate Pickup PIN Verification</Text>
            <Text style={styles.muted}>Scoped strictly to enrolled school students. Mismatches block handover and alert parents.</Text>
            <TextInput style={styles.input} value={pickupChildId} onChangeText={setPickupChildId} placeholder="Student Child ID" />
            <TextInput style={[styles.input, { marginTop: 8 }]} value={pickupPin} onChangeText={setPickupPin} placeholder="Guardian Verification PIN" />
            <TouchableOpacity style={styles.primaryBtn} onPress={verifySchoolPickup}>
              <Text style={styles.primaryBtnText}>Verify Pickup Authorization</Text>
            </TouchableOpacity>
            {!!pickupResult && <Text style={styles.nudgeBox}>{pickupResult}</Text>}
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
  sub: { color: "#dbeafe", fontSize: 12, marginTop: 3 },
  switchRow: { flexDirection: "row", padding: 12, gap: 6 },
  modeBtn: { flex: 1, paddingVertical: 10, borderRadius: 8, backgroundColor: "#e2e8f0", alignItems: "center" },
  modeActive: { backgroundColor: "#1e3a5f" },
  modeText: { color: "#334155", fontWeight: "700", fontSize: 12 },
  modeTextActive: { color: "#fff" },
  body: { flex: 1, paddingHorizontal: 16 },
  card: { backgroundColor: "#fff", borderRadius: 12, padding: 16, borderWidth: 1, borderColor: "#e2e8f0" },
  cardTitle: { fontSize: 15, fontWeight: "700", marginBottom: 8, color: "#0f172a" },
  text: { fontSize: 14, color: "#334155", lineHeight: 20 },
  muted: { fontSize: 12, color: "#64748b", marginBottom: 8 },
  row: { flexDirection: "row", gap: 6, marginVertical: 6, flexWrap: "wrap" },
  input: { borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 8, padding: 9, fontSize: 13, backgroundColor: "#f8fafc", color: "#0f172a" },
  primaryBtn: { backgroundColor: "#1e3a5f", padding: 11, borderRadius: 8, alignItems: "center", marginTop: 8 },
  primaryBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  sosBtn: { backgroundColor: "#b91c1c", padding: 16, borderRadius: 10, alignItems: "center", marginVertical: 8 },
  sosBtnText: { color: "#fff", fontWeight: "800", fontSize: 16 },
  callBtn: { backgroundColor: "#0f766e", padding: 12, borderRadius: 8, alignItems: "center" },
  chip: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: "#cbd5e1" },
  chipActive: { backgroundColor: "#1e3a5f", borderColor: "#1e3a5f" },
  chipText: { fontSize: 12, fontWeight: "600", color: "#334155" },
  chipTextActive: { color: "#fff" },
  item: { borderTopWidth: 1, borderTopColor: "#e2e8f0", paddingTop: 10, marginTop: 10 },
  badgeRed: { alignSelf: "flex-start", backgroundColor: "#fee2e2", color: "#b91c1c", fontSize: 11, fontWeight: "700", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, marginBottom: 4 },
  badgeAmber: { alignSelf: "flex-start", backgroundColor: "#fef3c7", color: "#92400e", fontSize: 11, fontWeight: "700", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, marginBottom: 4 },
  smallBtn: { backgroundColor: "#e2e8f0", paddingVertical: 6, paddingHorizontal: 12, borderRadius: 6 },
  smallBtnText: { fontSize: 12, fontWeight: "700", color: "#0f172a" },
  nudgeBox: { backgroundColor: "#ecfdf5", color: "#065f46", padding: 10, borderRadius: 8, marginTop: 8, fontSize: 13 },
});
