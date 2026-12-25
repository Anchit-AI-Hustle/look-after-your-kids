/* Look After Your Kids - Desktop Web & Mobile PWA Client */

const API_BASE = window.LAYK_API_BASE || (window.location.hostname.includes("pages.dev") || window.location.hostname === "look-after-your-kids.anchit-tandon.com"
  ? "https://api-look-after-your-kids.anchit-tandon.com"
  : "");

const state = {
  portal: "parent",
  tab: "overview",
  token: localStorage.getItem("layk_token") || "",
  user: JSON.parse(localStorage.getItem("layk_user") || "null"),
  authMode: "login",
  pendingSignup: null,
  showAuthPanel: false,
  apiOnline: null,
  nurseryShutterClosed: false,
  mapInstance: null,
};

const TABS = {
  parent: [
    { id: "overview", label: "Family Hub" },
    { id: "children", label: "Children & DPDP" },
    { id: "zones", label: "Safe Zones Map" },
    { id: "pickups", label: "Pickup PIN Passes" },
    { id: "alerts", label: "SOS vs AI Alerts" },
    { id: "transport", label: "School Bus" },
    { id: "safeguarding", label: "Safeguarding" },
    { id: "wellbeing", label: "Mood Timeline" },
    { id: "contacts", label: "Contacts & Export" },
  ],
  baby: [
    { id: "nursery", label: "Local-Edge Nursery Monitor" },
    { id: "ai-coach", label: "AI Need Predictor & Coach" },
    { id: "timeline", label: "Feeding / Diaper / Nap Log" },
    { id: "profiles", label: "Infant Profile & Consent" },
  ],
  child: [
    { id: "home", label: "My Safe Home" },
    { id: "mood", label: "Mood Check-In" },
    { id: "quests", label: "Safety Quests" },
    { id: "report", label: "Need Help Report" },
  ],
  school: [
    { id: "overview", label: "School Dashboard" },
    { id: "students", label: "Attendance Roster" },
    { id: "gate", label: "Gate Pickup Verifier" },
    { id: "transport", label: "Bus Fleet" },
    { id: "safeguarding", label: "Safeguarding" },
    { id: "audit", label: "Audit Trail" },
  ],
};

function defaultDemoState() {
  return {
    children: [
      { id: "ch_baby_01", display_name: "Aarav (Baby)", age_band: "infant_0_3", mode: "baby_infant", current_status_text: "Napping in Nursery (Local-Edge LAN)", medical_allergy_notes: "No known allergies", dpdp_verifiable_parental_consent: true, attendance: "at_home" },
      { id: "ch_kid_01", display_name: "Ananya", age_band: "8_to_12", mode: "child_school", current_status_text: "Checked In at Lotus Valley School", medical_allergy_notes: "Mild peanut allergy (carry antihistamine)", dpdp_verifiable_parental_consent: true, attendance: "checked_in" },
    ],
    baby_logs: [
      { id: "bl_01", child_id: "ch_baby_01", event_type: "feeding", note: "120 ml milk feed completed", logged_at: "07:15 AM" },
      { id: "bl_02", child_id: "ch_baby_01", event_type: "nap_start", note: "Settled on back in clear crib", logged_at: "08:05 AM" },
    ],
    safe_zones: [
      { id: "sz_01", child_id: "ch_kid_01", label: "Home (Sector 50, Noida)", lat: 28.5721, lon: 77.3622, radius_meters: 250 },
      { id: "sz_02", child_id: "ch_kid_01", label: "Lotus Valley School Campus", lat: 28.5458, lon: 77.3812, radius_meters: 300 },
      { id: "sz_03", child_id: "ch_kid_01", label: "Grandparents House", lat: 28.5892, lon: 77.3490, radius_meters: 200 },
    ],
    buses: [
      { id: "bus_01", route_name: "Route 14 - Sector 50 Express", vehicle_reg: "UP-16-BT-4821", gps_adapter_status: "awaiting_authorized_credentials (AIS-140 NavIC+4G)" },
      { id: "bus_02", route_name: "Route 07 - Expressway Link", vehicle_reg: "UP-16-BT-2190", gps_adapter_status: "awaiting_authorized_credentials (AIS-140 NavIC+4G)" },
    ],
    pickups: [
      { id: "pk_01", child_id: "ch_kid_01", person_name: "Meera Sharma", relation: "Mother", verification_pin: "482910" },
      { id: "pk_02", child_id: "ch_kid_01", person_name: "Rajesh Sharma", relation: "Grandfather", verification_pin: "739104" },
    ],
    pickup_events: [
      { id: "pe_01", result: "APPROVED", matched_person: "Meera Sharma", child_id: "ch_kid_01", created_at: "Yesterday 02:15 PM" },
    ],
    sos_alerts: [],
    ai_alerts: [
      { id: "ai_01", title: "Nursery Sound Spike (Local-Edge Test)", detail: "Sustained cry-band audio detected locally for 22s. Visual check suggested.", status: "open" },
    ],
    safeguarding: [
      { id: "sg_01", category: "other", description: "Requesting school marshal presence near Gate 2 crossing during dispersal.", status: "in_review" },
    ],
    moods: [
      { id: "md_01", mood_tag: "happy", note: "Enjoyed science lab today", created_at: "Yesterday 04:10 PM" },
    ],
    contacts: [
      { priority: 1, name: "Meera Sharma", relation: "Mother", phone: "9811001122" },
      { priority: 2, name: "Rohan Sharma", relation: "Father", phone: "9811003344" },
      { priority: 3, name: "Childline India", relation: "National Helpline", phone: "1098" },
    ],
    quests: [
      { id: "q1", title: "Never Share OTPs or Home Address Online", tip: "Even if someone says they know your school, never share OTPs, home address, or daily schedule in chats or games.", done: true },
      { id: "q2", title: "Verify Your School Pickup Code Word", tip: "Always wait inside the school gate until the teacher verifies your parent or guardian's 6-digit pickup PIN.", done: false },
      { id: "q3", title: "Screenshot & Tell a Trusted Adult", tip: "If anyone sends unkind messages or strange links, do not reply. Take a screenshot and use Need Help Report.", done: false },
    ],
    audit_logs: [
      { action: "GATE_PICKUP_VERIFIED", detail: "Meera Sharma verified for Ananya (ch_kid_01)", entry_hash: "8c41b2e91f04a7d2c1189e0a" },
      { action: "DPDP_CONSENT_RECORDED", detail: "Verifiable parental consent logged under DPDP Act 2023 Sec. 9", entry_hash: "3f9a10e2b88c4d10902ab17f" },
    ],
  };
}

function getDemoState() {
  try {
    const raw = localStorage.getItem("layk_local_demo_state");
    if (raw) return JSON.parse(raw);
  } catch {}
  const d = defaultDemoState();
  localStorage.setItem("layk_local_demo_state", JSON.stringify(d));
  return d;
}

function saveDemoState(d) {
  localStorage.setItem("layk_local_demo_state", JSON.stringify(d));
}

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function updateConnPill(isLive) {
  state.apiOnline = isLive;
  const pill = document.getElementById("conn-pill");
  if (!pill) return;
  if (isLive) {
    pill.textContent = "Live FastAPI Connected";
    pill.className = "conn-pill live";
  } else {
    pill.textContent = "Local Interactive Preview (Demo Data)";
    pill.className = "conn-pill local";
  }
}

async function checkApiHealth() {
  try {
    const res = await fetch(`${API_BASE}/health`, { method: "GET" });
    updateConnPill(res.ok);
  } catch {
    updateConnPill(false);
  }
}

function isLocalMode() {
  return state.apiOnline === false || (state.user && state.user.local_only);
}

function localBannerHtml() {
  if (!isLocalMode()) return "";
  return `<div class="card" style="border-color:var(--amber);background:var(--amber-soft);padding:12px 16px;font-size:13px;"><strong>Local Interactive Preview (Backend Offline - Demo Data, Not Live Feeds):</strong> All 4 portals, Safe Zones map, Nursery monitor, Child SOS, and Gate PIN verifier work interactively in browser storage until the live FastAPI backend is reachable.</div>`;
}

async function apiFetch(path, opts = {}) {
  const headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
  if (state.token) headers["Authorization"] = `Bearer ${state.token}`;
  const res = await fetch(`${API_BASE}${path}`, Object.assign({}, opts, { headers }));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.detail || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  updateConnPill(true);
  return data;
}

function destroyMap() {
  if (window.LAYKModules) window.LAYKModules.destroyAll();
  if (state.mapInstance) {
    state.mapInstance.remove();
    state.mapInstance = null;
  }
}

function openAuthView() {
  state.showAuthPanel = !state.showAuthPanel;
  render();
}

function enterDemoPortal() {
  const role = roleForPortal(state.portal);
  state.token = `local_demo_${role}`;
  state.user = {
    id: `demo_${role}`,
    phone: "9811001122",
    full_name: role === "child" ? "Ananya" : role === "school_admin" ? "Principal Nair (Preview)" : "Meera Sharma (Preview)",
    role,
    family_id: role === "school_admin" ? null : "fam_sharma_01",
    school_id: role === "school_admin" ? "sch_lotus_01" : null,
    local_only: true,
  };
  localStorage.setItem("layk_token", state.token);
  localStorage.setItem("layk_user", JSON.stringify(state.user));
  render();
}

function switchPortal(p) {
  state.portal = p;
  state.tab = TABS[p][0].id;
  document.body.className = `portal-${p}`;
  const subMap = {
    parent: "Parent Family Safety, Safe Zones & DPDP Consent Hub",
    baby: "Baby & Infant Nursery Hub (0-3 yrs) - Local-Edge LAN Only",
    child: "Child Safe Space - Transparent Location, SOS & Quests",
    school: "School Safeguarding, Attendance & Gate Pickup PIN Portal",
  };
  const sub = document.getElementById("brand-sub");
  if (sub) sub.textContent = subMap[p] || subMap.parent;
  ["parent", "baby", "child", "school"].forEach((k) => {
    const btn = document.getElementById(`btn-${k}`);
    if (btn) btn.classList.toggle("active", k === p);
  });
  render();
}

function switchTab(id) { state.tab = id; render(); }

function renderNav() {
  const list = TABS[state.portal] || TABS.parent;
  document.getElementById("subnav").innerHTML = list.map((t) => `<button class="pill-btn ${state.tab === t.id ? "active" : ""}" onclick="switchTab('${t.id}')">${esc(t.label)}</button>`).join("");
  document.getElementById("mobile-nav").innerHTML = list.slice(0, 5).map((t) => `<button class="${state.tab === t.id ? "active" : ""}" onclick="switchTab('${t.id}')">${esc(t.label.split(" ")[0])}</button>`).join("");
}

function setAuthMode(mode) { state.authMode = mode; if (mode === "login") state.pendingSignup = null; render(); }

function roleForPortal(p) {
  if (p === "child") return "child";
  if (p === "school") return "school_admin";
  return "parent";
}

function normalizePhoneInput(raw) {
  let digits = String(raw || "").replace(/\D+/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

async function computeSha256Hex(text) {
  if (window.crypto && window.crypto.subtle) {
    const buf = new TextEncoder().encode(text);
    const digest = await window.crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `h_${Date.now().toString(16)}`;
}

function getLocalPinStore() { try { return JSON.parse(localStorage.getItem("layk_local_pin_users") || "{}"); } catch { return {}; } }
function saveLocalPinStore(store) { localStorage.setItem("layk_local_pin_users", JSON.stringify(store)); }

function needsAuth() {
  if (!state.token || !state.user) return true;
  if ((state.portal === "parent" || state.portal === "baby") && state.user.role !== "parent") return true;
  if (state.portal === "child" && state.user.role !== "child") return true;
  if (state.portal === "school" && !["school_admin", "safeguarding_officer", "transport_operator"].includes(state.user.role)) return true;
  return false;
}

async function doPhoneAuth(ev) {
  ev.preventDefault();
  const errEl = document.getElementById("l-err");
  errEl.textContent = "";
  const isSignup = state.authMode === "signup";
  const pending = state.pendingSignup;
  const phone = normalizePhoneInput(document.getElementById("l-phone").value);
  const pin = String(document.getElementById("l-pin").value || "").trim();
  const fullName = (document.getElementById("l-name") || {}).value?.trim() || "";
  const role = roleForPortal(state.portal);

  if (phone.length !== 10) { errEl.textContent = "Please enter a valid 10-digit mobile number."; return; }
  if (!/^\d{4}$/.test(pin)) { errEl.textContent = "PIN must be exactly 4 digits."; return; }
  if (isSignup && !pending) {
    const pin2 = String((document.getElementById("l-pin2") || {}).value || "").trim();
    if (pin !== pin2) { errEl.textContent = "Both 4-digit PIN entries must match."; return; }
  }

  const endpoint = isSignup ? "/api/auth/phone-signup" : "/api/auth/phone-login";
  const payload = isSignup ? { phone, pin, full_name: fullName || `User ${phone.slice(-4)}`, role } : { phone, pin };

  try {
    const data = await apiFetch(endpoint, { method: "POST", body: JSON.stringify(payload) });
    state.token = data.access_token;
    state.user = data.user;
    state.pendingSignup = null;
    state.authMode = "login";
    state.showAuthPanel = false;
    localStorage.setItem("layk_token", state.token);
    localStorage.setItem("layk_user", JSON.stringify(state.user));
    render();
    return;
  } catch (e) {
    const msg = String(e.message || "");
    if (!isSignup && (e.status === 404 || msg === "USER_NOT_FOUND")) {
      state.pendingSignup = { phone, pin };
      state.authMode = "signup";
      render();
      return;
    }
    const isNetworkErr = e instanceof TypeError || msg.toLowerCase().includes("failed to fetch") || msg.toLowerCase().includes("network");
    if (!isNetworkErr) { errEl.textContent = msg; return; }
    updateConnPill(false);
    const store = getLocalPinStore();
    const key = `${role}:${phone}`;
    const pinHash = await computeSha256Hex(`layk_pin_v1:${key}:${pin}`);
    if (!isSignup) {
      const rec = store[key];
      if (!rec) { state.pendingSignup = { phone, pin }; state.authMode = "signup"; render(); return; }
      if (rec.pin_hash !== pinHash) { errEl.textContent = "Incorrect 4-digit PIN for this mobile number."; return; }
    } else {
      if (store[key]) { errEl.textContent = "This mobile number already has a PIN for this portal. Switch to Sign In."; return; }
      store[key] = { id: `local_${role}_${phone}`, phone, full_name: fullName || `User ${phone.slice(-4)}`, role, family_id: role === "school_admin" ? null : `fam_${phone.slice(-6)}`, school_id: role === "school_admin" ? "sch_lotus_01" : null, pin_hash: pinHash, local_only: true };
      saveLocalPinStore(store);
    }
    const rec = store[key];
    state.token = `local_pin_${key}`;
    state.user = { id: rec.id, phone: rec.phone, full_name: rec.full_name, role: rec.role, family_id: rec.family_id, school_id: rec.school_id, local_only: true };
    state.pendingSignup = null;
    state.authMode = "login";
    state.showAuthPanel = false;
    localStorage.setItem("layk_token", state.token);
    localStorage.setItem("layk_user", JSON.stringify(state.user));
    render();
  }
}

function doLogout() {
  state.token = "";
  state.user = null;
  state.pendingSignup = null;
  localStorage.removeItem("layk_token");
  localStorage.removeItem("layk_user");
  render();
}

function ringGaugeSvg(valText, pct, color, label) {
  return `
    <div class="gauge-box">
      <svg width="92" height="92" viewBox="0 0 36 36">
        <circle cx="18" cy="18" r="15" fill="none" stroke="rgba(124,58,237,0.16)" stroke-width="3.5"></circle>
        <circle cx="18" cy="18" r="15" fill="none" stroke="${color}" stroke-width="3.5" stroke-dasharray="${pct} 100" stroke-linecap="round" transform="rotate(-90 18 18)"></circle>
        <text x="18" y="20" text-anchor="middle" fill="#132238" font-size="6.8" font-weight="900">${esc(valText)}</text>
      </svg>
      <div style="font-size:12px;font-weight:800;color:var(--muted);margin-top:2px;">${esc(label)}</div>
    </div>
  `;
}

function nurseryWaveformSvg(closed) {
  const heights = closed ? [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4] : [14, 24, 18, 32, 20, 12, 28, 36, 16, 22, 14, 26];
  return `
    <svg width="210" height="44" viewBox="0 0 210 44" style="display:block;margin:10px auto 0;">
      ${heights.map((h, idx) => `<rect x="${idx * 17 + 4}" y="${42 - h}" width="9" height="${h}" rx="4" fill="${closed ? "#6d28d9" : "#c4b5fd"}"></rect>`).join("")}
    </svg>
  `;
}

const LAYK_INDIA_SHORTHAND = [
  [/\bgk\s*-?\s*2\b|\bgk\s*ii\b/gi, "Greater Kailash Part 2, New Delhi"],
  [/\bgk\s*-?\s*1\b|\bgk\s*i\b/gi, "Greater Kailash Part 1, New Delhi"],
  [/\bcr\s*park\b/gi, "Chittaranjan Park, New Delhi"],
  [/\bcp\b/gi, "Connaught Place, New Delhi"],
  [/\bbkc\b/gi, "Bandra Kurla Complex, Mumbai"],
  [/\bhsr\b/gi, "HSR Layout, Bengaluru"],
  [/\bsec(?:tor)?\.?\s*(\d+[a-z]?)\b/gi, "Sector $1"],
];

const LAYK_LOCAL_PLACES = [
  { keys: ["gk2", "gk-2", "gk 2", "greater kailash 2", "greater kailash part 2"], name: "Greater Kailash Part 2 (GK2), New Delhi, India", lat: 28.5343, lon: 77.2435, zoom: 18 },
  { keys: ["gk1", "gk-1", "gk 1", "greater kailash 1", "greater kailash part 1"], name: "Greater Kailash Part 1 (GK1), New Delhi, India", lat: 28.5504, lon: 77.2345, zoom: 18 },
  { keys: ["sector 50 noida", "sec 50 noida", "noida sector 50"], name: "Sector 50, Noida, Uttar Pradesh, India", lat: 28.5721, lon: 77.3622, zoom: 19 },
  { keys: ["sector 18 noida", "sec 18 noida", "noida sector 18"], name: "Sector 18, Noida, Uttar Pradesh, India", lat: 28.5708, lon: 77.3261, zoom: 19 },
  { keys: ["lotus valley"], name: "Lotus Valley School Campus, Noida, India", lat: 28.5458, lon: 77.3812, zoom: 18 },
  { keys: ["connaught place", "cp new delhi"], name: "Connaught Place, New Delhi, India", lat: 28.6315, lon: 77.2167, zoom: 18 },
];

function expandLaykIndiaQuery(raw) {
  let q = String(raw || "").trim().replace(/\s+/g, " ");
  LAYK_INDIA_SHORTHAND.forEach(([re, rep]) => { q = q.replace(re, rep); });
  return q.replace(/(New Delhi)(?:,\s*New Delhi)+/gi, "New Delhi").trim();
}

function updateSafeZoneZoomBadge() {
  const b = document.getElementById("layk-zoom-badge");
  if (!b || !state.mapInstance) return;
  b.textContent = `Zoom ${Math.round(state.mapInstance.getZoom() * 10) / 10} / 22`;
}

function setSafeZoneZoom(z) {
  if (!state.mapInstance) return;
  const target = Math.max(2, Math.min(22, Number(z)));
  if (target <= 5) state.mapInstance.flyTo([22.5937, 78.9629], target, { duration: 0.9 });
  else state.mapInstance.setZoom(target);
}

function zoomSafeZoneStreet(lat, lon, zoomLevel) {
  if (!state.mapInstance) return;
  state.mapInstance.flyTo([Number(lat), Number(lon)], Number(zoomLevel || 19), { duration: 0.95 });
}

function safeZoneMapToolbarHtml() {
  return `
    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
      <form onsubmit="searchSafeZonePlace(event)" style="display:flex;align-items:center;gap:6px;">
        <input id="layk-map-search-q" type="text" placeholder="Search any home, school, street or city (India &amp; Global)" style="width:270px;padding:6px 9px;font-size:12px;" />
        <button type="submit" class="btn btn-primary btn-sm">Zoom Street</button>
      </form>
      <span id="layk-map-search-status" style="font-size:11.5px;color:var(--primary);"></span>
      <button type="button" class="btn btn-sm" onclick="setSafeZoneZoom(5)">India</button>
      <button type="button" class="btn btn-sm" onclick="setSafeZoneZoom(13)">City</button>
      <button type="button" class="btn btn-sm" onclick="setSafeZoneZoom(19)">Street z19</button>
      <button type="button" class="btn btn-sm" onclick="setSafeZoneZoom(21)">House z21</button>
      <button type="button" class="btn btn-primary btn-sm" onclick="openLaykStreetViewAtCenter()">Real Street View 360</button>
      <span id="layk-zoom-badge" class="badge badge-info" style="font-size:11px;">Zoom 15 / 22</span>
    </div>
  `;
}

function laykStreetViewCardHtml(lat, lon, label) {
  const la = Number(lat || 28.5721), lo = Number(lon || 77.3622);
  const title = label || "Home / School Street View (Click any road on map to inspect)";
  return `
    <div id="layk-sv-card" class="card" style="margin-top:12px;border-color:var(--primary);">
      <div class="card-title" style="flex-wrap:wrap;gap:8px;">
        <span><strong id="layk-sv-title">Real Street View 360: ${esc(title)}</strong><div id="layk-sv-coords" style="font-size:11.5px;color:var(--muted);font-weight:400;">${la.toFixed(5)}, ${lo.toFixed(5)} | Real-world street view of houses, shops, roads &amp; school gates</div></span>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm" onclick="rotateLaykStreetView(0)">North</button>
          <button type="button" class="btn btn-sm" onclick="rotateLaykStreetView(90)">East</button>
          <button type="button" class="btn btn-sm" onclick="rotateLaykStreetView(180)">South</button>
          <button type="button" class="btn btn-sm" onclick="rotateLaykStreetView(270)">West</button>
          <a id="layk-sv-ext" class="btn btn-primary btn-sm" target="_blank" rel="noopener" style="text-decoration:none;" href="https://www.google.com/maps/@?api=1&amp;map_action=pano&amp;viewpoint=${la},${lo}">Open Fullscreen 360</a>
        </div>
      </div>
      <iframe id="layk-sv-iframe" src="https://maps.google.com/maps?q=&amp;layer=c&amp;cbll=${la},${lo}&amp;cbp=12,0,0,0,0&amp;output=svembed" style="width:100%;height:360px;border:0;border-radius:12px;background:#0f172a;display:block;" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen title="Real Street View 360"></iframe>
    </div>
  `;
}

function openLaykStreetView(lat, lon, label, heading) {
  state.sv = { lat: Number(lat), lon: Number(lon), label: label || "Selected Street", heading: heading != null ? Number(heading) : ((state.sv && state.sv.heading) || 0) };
  const fr = document.getElementById("layk-sv-iframe");
  const ti = document.getElementById("layk-sv-title");
  const co = document.getElementById("layk-sv-coords");
  const ex = document.getElementById("layk-sv-ext");
  if (!fr) return;
  if (ti) ti.textContent = "Real Street View 360: " + state.sv.label;
  if (co) co.textContent = `${state.sv.lat.toFixed(5)}, ${state.sv.lon.toFixed(5)} | Heading ${state.sv.heading} deg | Click any road on map to inspect houses, shops & school gates`;
  fr.src = `https://maps.google.com/maps?q=&layer=c&cbll=${state.sv.lat},${state.sv.lon}&cbp=12,${state.sv.heading},0,0,0&output=svembed`;
  if (ex) ex.href = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${state.sv.lat},${state.sv.lon}&heading=${state.sv.heading}`;
}

function rotateLaykStreetView(h) {
  const s = state.sv || { lat: 28.5721, lon: 77.3622, label: "Selected Street" };
  openLaykStreetView(s.lat, s.lon, s.label, h);
}

function openLaykStreetViewAtCenter() {
  if (!state.mapInstance) return;
  const c = state.mapInstance.getCenter();
  openLaykStreetView(c.lat, c.lng, "Current Map Center", 0);
  const card = document.getElementById("layk-sv-card");
  if (card) card.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function searchSafeZonePlace(ev) {
  if (ev) ev.preventDefault();
  const inp = document.getElementById("layk-map-search-q");
  const st = document.getElementById("layk-map-search-status");
  if (!inp || !state.mapInstance) return;
  const q = inp.value.trim();
  if (!q) return;
  if (st) st.textContent = "Searching location...";
  const expanded = expandLaykIndiaQuery(q);
  const low = q.toLowerCase();
  let hit = (q.length <= 14) ? LAYK_LOCAL_PLACES.find((p) => p.keys.some((k) => low === k || low.includes(k))) : null;
  if (!hit) {
    try {
      const qEnc = encodeURIComponent(expanded) + "&countrycodes=in";
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${qEnc}`);
      const rows = await res.json();
      if (rows && rows.length) {
        hit = { lat: Number(rows[0].lat), lon: Number(rows[0].lon), name: rows[0].display_name, zoom: 19 };
      }
    } catch {}
  }
  if (!hit) {
    hit = LAYK_LOCAL_PLACES.find((p) => p.keys.some((k) => low === k || low.includes(k) || expanded.toLowerCase().includes(k)));
  }
  if (!hit) {
    try {
      const resG = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`);
      const rowsG = await resG.json();
      if (rowsG && rowsG.length) {
        hit = { lat: Number(rowsG[0].lat), lon: Number(rowsG[0].lon), name: rowsG[0].display_name, zoom: 19 };
      }
    } catch {}
  }
  if (!hit) {
    if (st) st.textContent = "Location not found (try adding city or country)";
    return;
  }
  if (state.searchMarker) {
    state.mapInstance.removeLayer(state.searchMarker);
    state.searchMarker = null;
  }
  state.mapInstance.flyTo([hit.lat, hit.lon], hit.zoom || 19, { duration: 1.0 });
  const sv = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${hit.lat},${hit.lon}`;
  state.searchMarker = L.marker([hit.lat, hit.lon]).addTo(state.mapInstance)
    .bindPopup(
      `<strong>${esc(hit.name)}</strong><div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px;">` +
      `<button class="btn btn-primary btn-sm" onclick="openLaykStreetView(${hit.lat},${hit.lon},'${esc(hit.name.split(',')[0].replace(/'/g, ''))}')">Real Street View 360</button>` +
      `<button class="btn btn-sm" onclick="zoomSafeZoneStreet(${hit.lat},${hit.lon},21)">House Max (z21)</button>` +
      `<a class="btn btn-sm" href="${sv}" target="_blank" rel="noopener" style="text-decoration:none;">Open Full 360</a></div>`
    ).openPopup();
  openLaykStreetView(hit.lat, hit.lon, hit.name.split(",")[0]);
  if (st) st.textContent = `Zoomed (z${hit.zoom || 19}) + Real Street View`;
}

function initSafeZonesMap(elId, zones) {
  const el = document.getElementById(elId);
  if (!el || typeof L === "undefined") return;
  destroyMap();
  state.searchMarker = null;
  const center = zones.length ? [zones[0].lat, zones[0].lon] : [28.5721, 77.3622];
  const map = L.map(elId, {
    minZoom: 2,
    maxZoom: 22,
    worldCopyJump: true,
    zoomSnap: 0.5,
    zoomDelta: 1,
    scrollWheelZoom: true,
    doubleClickZoom: true,
    boxZoom: true,
    touchZoom: true,
    wheelPxPerZoomLevel: 85,
  }).setView(center, 15);
  L.control.scale({ imperial: false }).addTo(map);
  const osmHousesShops = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxNativeZoom: 19,
    maxZoom: 22,
    attribution: "&copy; OpenStreetMap contributors",
  });
  const voyagerHD = L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
    subdomains: "abcd",
    maxNativeZoom: 20,
    maxZoom: 22,
    attribution: "&copy; OpenStreetMap &copy; CARTO",
  });
  const satHybrid = L.layerGroup([
    L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 16, maxZoom: 22, attribution: "Tiles &copy; Esri" }),
    L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 15, maxZoom: 22 }),
  ]);
  osmHousesShops.addTo(map);
  L.control.layers({
    "Houses, Streets & Shops (OSM 2-22)": osmHousesShops,
    "HD Streets & Landmarks (CARTO 2-22)": voyagerHD,
    "Satellite Hybrid (Aerial 2-22)": satHybrid,
  }, null, { position: "topright" }).addTo(map);
  const pts = [];
  zones.forEach((z) => {
    pts.push([z.lat, z.lon]);
    const sv = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${z.lat},${z.lon}`;
    const pop = `<strong>${esc(z.label)}</strong><br/>Safe Zone Radius: ${esc(z.radius_meters)}m<div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px;"><button class="btn btn-primary btn-sm" onclick="zoomSafeZoneStreet(${z.lat},${z.lon})">Zoom House/Street (z19)</button><a class="btn btn-sm" href="${sv}" target="_blank" rel="noopener" style="text-decoration:none;">Street View 360</a></div>`;
    L.circle([z.lat, z.lon], { color: "#16a34a", fillColor: "#22c55e", fillOpacity: 0.22, radius: Number(z.radius_meters || 200) }).addTo(map).bindPopup(pop);
    L.marker([z.lat, z.lon]).addTo(map).bindPopup(pop);
  });
  if (pts.length > 1) map.fitBounds(L.latLngBounds(pts).pad(0.28), { maxZoom: 16 });
  state.mapInstance = map;
  map.on("zoomend", updateSafeZoneZoomBadge);
  map.on("click", (e) => {
    if (document.getElementById("layk-sv-iframe")) {
      openLaykStreetView(e.latlng.lat, e.latlng.lng, "Clicked Street");
    }
  });
  updateSafeZoneZoomBadge();
  setTimeout(() => {
    if (state.mapInstance === map) {
      map.invalidateSize();
      updateSafeZoneZoomBadge();
    }
  }, 150);
}

async function renderParent() {
  const main = document.getElementById("main-content");
  const demo = getDemoState();
  const useLocal = isLocalMode();

  if (state.tab === "overview") {
    let ov = null;
    let zones = demo.safe_zones;
    if (!useLocal) {
      try {
        const [ovRes, zRes] = await Promise.all([apiFetch("/api/parent/overview"), apiFetch("/api/parent/safe-zones")]);
        ov = ovRes;
        if (zRes.safe_zones && zRes.safe_zones.length) zones = zRes.safe_zones;
      } catch { updateConnPill(false); }
    }
    if (!ov) {
      ov = {
        children: demo.children,
        sos_count: demo.sos_alerts.filter((a) => a.status !== "resolved").length,
        ai_risk_count: demo.ai_alerts.filter((a) => a.status !== "resolved").length,
      };
    }
    main.innerHTML = `
      <div class="hero-banner">
        <div class="hero-visual-grid">
          <div>
            <h1 class="hero-title">Welcome back, ${esc((state.user && state.user.full_name) || "Meera Sharma (Family Preview)")}</h1>
            <p class="hero-sub">Multi-Room Smart Home Edge Cameras + Safe Zones + DPDP Act 2023 Section 9 Compliant</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;">
              <button class="btn" style="background:#fff;color:var(--primary);" onclick="switchPortal('baby')">Open Smart Room Cameras (4 Active)</button>
              <button class="btn" style="background:rgba(255,255,255,0.18);color:#fff;border-color:rgba(255,255,255,0.35);" onclick="switchTab('zones')">Safe Zones Map</button>
              ${state.token ? `<button class="btn" style="background:rgba(255,255,255,0.18);color:#fff;border-color:rgba(255,255,255,0.35);" onclick="doLogout()">Sign Out</button>` : ""}
            </div>
          </div>
          <img src="assets/family-safety-hero.webp" alt="Family safety overview" class="hero-art-img" />
        </div>
      </div>
      <div id="parent-room-wall-mount"></div>
      ${localBannerHtml()}
      <div class="grid-cards">
        ${ov.children.map((c) => `
          <div class="child-card">
            <div style="display:flex;align-items:center;gap:12px;">
              <div class="child-avatar">${esc((c.display_name || "C").slice(0, 2).toUpperCase())}</div>
              <div>
                <div style="font-size:16px;font-weight:900;">${esc(c.display_name)}</div>
                <span class="badge ${c.mode === "baby_infant" ? "badge-info" : "badge-ok"}">${esc(c.mode === "baby_infant" ? "Baby / Infant (0-3)" : "School & Safe Zones")}</span>
              </div>
            </div>
            <div style="font-size:13px;color:var(--muted);">${esc(c.current_status_text)}</div>
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span class="badge badge-ok">DPDP Consent Verified</span>
              ${c.mode === "baby_infant" ? `<button class="btn btn-primary btn-sm" onclick="switchPortal('baby')">Nursery Hub</button>` : `<button class="btn btn-sm" onclick="switchTab('zones')">Safe Zones</button>`}
            </div>
          </div>
        `).join("")}
      </div>
      <div class="grid-2">
        <div class="card" style="margin-bottom:0;">
          <div class="card-title"><span>Live Family Safe Zones</span><button class="btn btn-sm" onclick="switchTab('zones')">Manage Zones</button></div>
          <div id="overview-zones-map" class="map-box" style="height:290px;"></div>
        </div>
        <div class="card" style="margin-bottom:0;">
          <div class="card-title"><span>Alert Triage &amp; School Handover</span><button class="btn btn-sm" onclick="switchTab('alerts')">View All</button></div>
          <div style="display:flex;gap:10px;margin-bottom:14px;flex-wrap:wrap;">
            <span class="badge badge-red" style="font-size:12px;padding:6px 12px;">Child SOS: ${ov.sos_count}</span>
            <span class="badge badge-amber" style="font-size:12px;padding:6px 12px;">AI / Sensor Cues: ${ov.ai_risk_count}</span>
          </div>
          <p style="font-size:13px;color:var(--muted);margin-top:0;">Quick Guardian Gate PINs:</p>
          ${demo.pickups.slice(0, 2).map((p) => `<div class="pickup-pass"><div><strong>${esc(p.person_name)}</strong><div style="font-size:12px;color:var(--muted);">${esc(p.relation)}</div></div><div class="pin-digits">${esc(p.verification_pin)}</div></div>`).join("")}
        </div>
      </div>
    `;
    initSafeZonesMap("overview-zones-map", zones);
    if (window.LAYKModules) {
      window.LAYKModules.renderSmartRoomWall(document.getElementById("parent-room-wall-mount"), function (rm) {
        const d = getDemoState();
        d.ai_alerts.unshift({ id: `ai_rm_${Date.now().toString().slice(-4)}`, title: rm.name, detail: rm.hazardLabel, status: "open" });
        saveDemoState(d);
      });
    }
    return;
  }

  if (state.tab === "children") {
    let kids = demo.children;
    if (!useLocal) { try { const d = await apiFetch("/api/parent/children"); kids = d.children || kids; } catch { updateConnPill(false); } }
    main.innerHTML = `
      <div class="card">
        <div class="card-title"><span>Children &amp; DPDP Act 2023 Section 9 Consent</span><span class="badge badge-ok">Zero Ad Profiling</span></div>
        <table><thead><tr><th>Child</th><th>Age Band</th><th>Mode</th><th>DPDP Consent</th></tr></thead><tbody>
        ${kids.map((c) => `<tr><td><strong>${esc(c.display_name)}</strong></td><td>${esc(c.age_band)}</td><td><code>${esc(c.mode)}</code></td><td><span class="badge badge-ok">${c.dpdp_verifiable_parental_consent ? "Verified" : "Missing"}</span></td></tr>`).join("")}
        </tbody></table>
      </div>
      <div class="card">
        <div class="card-title"><span>Add Child / Baby Profile (POST /api/parent/children)</span></div>
        <form class="form-grid" onsubmit="addChildProfile(event)">
          <div><label>Child Display Name</label><input id="ch-name" placeholder="e.g. Kabir" required /></div>
          <div><label>Age Band</label><select id="ch-age"><option value="infant_0_3">Infant (0-3 yrs)</option><option value="under_8">Under 8</option><option value="8_to_12">8 to 12</option><option value="13_to_17">13 to 17</option></select></div>
          <div><label>Portal Mode</label><select id="ch-mode"><option value="baby_infant">Baby / Infant Nursery Mode</option><option value="child_school">Child &amp; School Safety Mode</option></select></div>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--ink);"><input id="ch-consent" type="checkbox" style="width:auto;" required /> I grant verifiable parental consent under DPDP Act 2023 Section 9.</label>
          <button class="btn btn-primary" type="submit">Add Child Profile</button>
        </form>
      </div>
    `;
    return;
  }

  if (state.tab === "zones") {
    let zones = demo.safe_zones;
    let kids = demo.children;
    if (!useLocal) {
      try {
        const [zRes, kRes] = await Promise.all([apiFetch("/api/parent/safe-zones"), apiFetch("/api/parent/children")]);
        if (zRes.safe_zones && zRes.safe_zones.length) zones = zRes.safe_zones;
        if (kRes.children && kRes.children.length) kids = kRes.children;
      } catch { updateConnPill(false); }
    }
    main.innerHTML = `
      ${localBannerHtml()}
      <div class="card">
        <div class="card-title"><span>Transparent Safe Zones Map</span><span class="badge badge-ok">Visible to Child - Zero Covert Tracking</span></div>
        ${safeZoneMapToolbarHtml()}
        <div id="zones-map" class="map-box"></div>
      </div>
      ${laykStreetViewCardHtml(zones[0] ? zones[0].lat : 28.5721, zones[0] ? zones[0].lon : 77.3622, zones[0] ? zones[0].label : "Home Safe Zone")}
      <div class="grid-2">
        <div class="card" style="margin-bottom:0;">
          <div class="card-title"><span>Configured Geofences</span></div>
          ${zones.map((z) => `<div style="padding:9px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;"><strong>${esc(z.label)}</strong><span class="badge badge-ok">${esc(z.radius_meters)}m</span></div>`).join("")}
        </div>
        <div class="card" style="margin-bottom:0;">
          <div class="card-title"><span>Add Safe Zone (POST /api/parent/safe-zones)</span></div>
          <form class="form-grid" onsubmit="addSafeZone(event)">
            <div><label>Child</label><select id="sz-child">${kids.map((c) => `<option value="${esc(c.id)}">${esc(c.display_name)}</option>`).join("")}</select></div>
            <div><label>Zone Label</label><input id="sz-label" placeholder="e.g. Tuition Centre / Park" required /></div>
            <div><label>Radius (meters, min 100m)</label><input id="sz-rad" type="number" min="100" max="2000" value="200" required /></div>
            <button class="btn btn-primary" type="submit">Add Safe Zone to Map</button>
          </form>
        </div>
      </div>
    `;
    initSafeZonesMap("zones-map", zones);
    return;
  }

  if (state.tab === "pickups") {
    let pickups = demo.pickups;
    let events = demo.pickup_events;
    let kids = demo.children;
    if (!useLocal) {
      try {
        const [pRes, kRes] = await Promise.all([apiFetch("/api/parent/pickups"), apiFetch("/api/parent/children")]);
        pickups = pRes.authorized_pickups || pickups;
        events = pRes.pickup_events || events;
        if (kRes.children && kRes.children.length) kids = kRes.children;
      } catch { updateConnPill(false); }
    }
    main.innerHTML = `
      ${localBannerHtml()}
      <div class="grid-2">
        <div class="card" style="margin-bottom:0;">
          <div class="card-title"><span>Authorized Pickup PIN Passes</span></div>
          ${pickups.map((p) => `<div class="pickup-pass"><div><strong>${esc(p.person_name)}</strong><div style="font-size:12px;color:var(--muted);">${esc(p.relation)}</div></div><div class="pin-digits">${esc(p.verification_pin)}</div></div>`).join("")}
        </div>
        <div class="card" style="margin-bottom:0;">
          <div class="card-title"><span>Authorize New Guardian (POST /api/parent/pickups)</span></div>
          <form class="form-grid" onsubmit="addPickupPerson(event)">
            <div><label>Child</label><select id="pk-child">${kids.map((c) => `<option value="${esc(c.id)}">${esc(c.display_name)}</option>`).join("")}</select></div>
            <div><label>Guardian Full Name</label><input id="pk-name" placeholder="e.g. Priya Verma" required /></div>
            <div><label>Relation</label><input id="pk-rel" placeholder="e.g. Aunt / Authorized Driver" required /></div>
            <button class="btn btn-primary" type="submit">Generate 6-Digit Gate PIN</button>
          </form>
        </div>
      </div>
      <div class="card">
        <div class="card-title"><span>Recent School Gate Handover Events</span></div>
        ${events.map((e) => `<div style="padding:8px 0;border-bottom:1px solid var(--border);"><span class="badge ${e.result === "APPROVED" ? "badge-ok" : "badge-red"}">${esc(e.result)}</span> <strong>${esc(e.matched_person || "MISMATCH BLOCKED")}</strong> (${esc(e.created_at)})</div>`).join("") || "<p>No gate events yet.</p>"}
      </div>
    `;
    return;
  }

  if (state.tab === "alerts") {
    let sos = demo.sos_alerts;
    let ai = demo.ai_alerts;
    if (!useLocal) { try { const d = await apiFetch("/api/parent/alerts"); sos = d.child_sos_alerts || sos; ai = d.ai_sensor_risk_alerts || ai; } catch { updateConnPill(false); } }
    main.innerHTML = `
      ${localBannerHtml()}
      <div class="card">
        <div class="card-title"><span style="color:var(--danger);">Priority 1: Child-Initiated SOS</span><span class="badge badge-red">${sos.filter((a) => a.status !== "resolved").length} Open</span></div>
        ${sos.length ? sos.map((a) => `<div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;"><div><strong>${esc(a.title)}</strong> <span class="badge ${a.status === "resolved" ? "badge-ok" : "badge-red"}">${esc(a.status)}</span></div>${a.status !== "resolved" ? `<button class="btn btn-sm" onclick="actAlert('${esc(a.id)}','resolve','sos')">Resolve</button>` : ""}</div>`).join("") : "<p style='color:var(--muted);'>No active Child SOS alerts. Press SOS in Child Safe Space to test live priority escalation.</p>"}
      </div>
      <div class="card">
        <div class="card-title"><span style="color:var(--amber);">Priority 2: AI / Sensor Risk Cues (Parent Check Required)</span></div>
        ${ai.length ? ai.map((a) => `<div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;"><div><strong>${esc(a.title)}</strong>: ${esc(a.detail)} <span class="badge ${a.status === "resolved" ? "badge-ok" : "badge-amber"}">${esc(a.status)}</span></div>${a.status !== "resolved" ? `<div><button class="btn btn-sm" onclick="actAlert('${esc(a.id)}','acknowledge','ai')">Acknowledge</button> <button class="btn btn-sm" onclick="actAlert('${esc(a.id)}','resolve','ai')">Resolve</button></div>` : ""}</div>`).join("") : "<p>No AI/sensor risk alerts.</p>"}
      </div>
    `;
    return;
  }

  if (state.tab === "transport") {
    let buses = demo.buses;
    if (!useLocal) { try { const d = await apiFetch("/api/parent/transport"); if (d.buses) buses = d.buses; } catch { updateConnPill(false); } }
    main.innerHTML = `${localBannerHtml()}<div class="grid-2"><div class="card" style="margin-bottom:0;"><div class="card-title"><span>School Bus Corridor &amp; Near-Miss Greyspots</span><span class="badge badge-amber">RoadLens School Safety</span></div><div id="bus-corridor-map" class="map-box" style="height:280px;"></div></div><div class="card" style="margin-bottom:0;"><div class="card-title"><span>School-Zone Near-Miss Reduction (iRASTE 41% Benchmark)</span></div><div style="height:240px;position:relative;"><canvas id="bus-corridor-chart"></canvas></div><p style="font-size:11.5px;color:var(--muted);margin:8px 0 0;">Illustrative 90-day pilot template inspired by iRASTE Nagpur (41% fewer bus crashes).</p></div></div><div class="card"><div class="card-title"><span>School Bus Fleet (CMVR Rule 125H AIS-140)</span><span class="badge badge-amber">Awaiting Credentials</span></div><table><thead><tr><th>Route</th><th>Vehicle Reg</th><th>GPS Adapter Status</th></tr></thead><tbody>${buses.map((b) => `<tr><td><strong>${esc(b.route_name)}</strong></td><td><code>${esc(b.vehicle_reg)}</code></td><td><span class="badge badge-amber">${esc(b.gps_adapter_status)}</span></td></tr>`).join("")}</tbody></table></div>`;
    if (window.LAYKModules) { window.LAYKModules.renderSchoolBusCorridorMap("bus-corridor-map"); window.LAYKModules.renderCorridorSafetyChart("bus-corridor-chart"); }
    return;
  }

  if (state.tab === "safeguarding") {
    let cases = demo.safeguarding;
    if (!useLocal) { try { const d = await apiFetch("/api/parent/safeguarding"); cases = d.cases || cases; } catch { updateConnPill(false); } }
    main.innerHTML = `${localBannerHtml()}<div class="card"><div class="card-title"><span>Confidential Safeguarding Cases (POCSO Sec. 23 Identity Protected)</span></div>${cases.map((c) => `<div style="padding:10px 0;border-bottom:1px solid var(--border);"><strong>${esc(c.category)}</strong>: ${esc(c.description)} <span class="badge badge-amber">${esc(c.status)}</span></div>`).join("") || "<p>No open safeguarding cases.</p>"}</div>`;
    return;
  }

  if (state.tab === "wellbeing") {
    let moods = demo.moods;
    if (!useLocal) { try { const d = await apiFetch("/api/parent/wellbeing"); moods = d.checkins || moods; } catch { updateConnPill(false); } }
    main.innerHTML = `${localBannerHtml()}<div class="card"><div class="card-title"><span>Voluntary Mood Check-In Timeline (Non-Clinical)</span></div>${moods.map((m) => `<div style="padding:9px 0;border-bottom:1px solid var(--border);"><span class="badge badge-info">${esc(m.mood_tag)}</span> ${esc(m.note || "")} <span style="color:var(--muted);font-size:12px;">(${esc(m.created_at || "recent")})</span></div>`).join("") || "<p>No check-ins recorded yet.</p>"}</div>`;
    return;
  }

  let contacts = demo.contacts;
  if (!useLocal) { try { const d = await apiFetch("/api/parent/contacts"); contacts = d.contacts || contacts; } catch { updateConnPill(false); } }
  main.innerHTML = `
    ${localBannerHtml()}
    <div class="grid-2">
      <div class="card" style="margin-bottom:0;"><div class="card-title"><span>Emergency Contacts</span></div>${contacts.map((c) => `<div style="padding:8px 0;border-bottom:1px solid var(--border);">#${esc(c.priority)} <strong>${esc(c.name)}</strong> (${esc(c.relation)}): <a href="tel:${esc(c.phone)}">${esc(c.phone)}</a></div>`).join("")}</div>
      <div class="card" style="margin-bottom:0;">
        <div class="card-title"><span>Add Emergency Contact</span></div>
        <form class="form-grid" onsubmit="addEmergencyContact(event)">
          <div><label>Name</label><input id="ec-name" placeholder="Contact Name" required /></div>
          <div><label>Relation</label><input id="ec-rel" placeholder="e.g. Pediatrician / Guardian" required /></div>
          <div><label>Phone</label><input id="ec-phone" placeholder="10-digit Mobile Number" required /></div>
          <button class="btn btn-primary" type="submit">Save Contact</button>
        </form>
      </div>
    </div>
    <div class="card"><div class="card-title"><span>DPDP Act 2023 Data Portability</span></div><p style="font-size:13px;color:var(--muted);margin:0 0 12px;">Download all isolated family records stored in your account as JSON.</p><button class="btn btn-primary btn-sm" onclick="downloadDpdpExport()">Download Family Data (JSON)</button></div>
  `;
}

async function renderBabyPortal() {
  const main = document.getElementById("main-content");
  const demo = getDemoState();
  const useLocal = isLocalMode();
  let kids = demo.children;
  if (!useLocal) { try { const d = await apiFetch("/api/parent/children"); if (d.children && d.children.length) kids = d.children; } catch { updateConnPill(false); } }
  const baby = kids.find((c) => c.mode === "baby_infant") || kids[0];

  if (!baby) {
    main.innerHTML = `<div class="card"><strong>Add an infant profile with DPDP consent first</strong><div style="margin-top:10px;"><button class="btn btn-primary" onclick="switchPortal('parent');switchTab('children')">Add Infant Profile</button></div></div>`;
    return;
  }

  let logs = demo.baby_logs.filter((l) => l.child_id === baby.id);
  let nudge = "Keep the crib clear of loose pillows and blankets. Tap below to record the next feed or nap.";
  if (!useLocal) {
    try {
      const bData = await apiFetch(`/api/parent/baby/${encodeURIComponent(baby.id)}`);
      logs = bData.routine_logs || logs;
      if (bData.routine_nudge) nudge = bData.routine_nudge;
    } catch { updateConnPill(false); }
  }

  if (state.tab === "nursery") {
    main.innerHTML = `
      <div class="hero-banner">
        <div class="hero-visual-grid">
          <div>
            <h1 class="hero-title">${esc(baby.display_name)} - Smart Room Cameras &amp; Nursery Hub</h1>
            <p class="hero-sub">Every room camera runs continuous local-edge hazard &amp; acoustic analysis on your home Wi-Fi (0 KB cloud video upload).</p>
          </div>
          <img src="assets/nursery-edge-hero.webp" alt="Local-edge baby nursery monitor" class="hero-art-img" />
        </div>
      </div>
      ${localBannerHtml()}
      <div class="card" style="border-color:#7c3aed;background:#ede9fe;font-size:12.5px;padding:12px 16px;">
        <strong>CDSCO Non-Medical Disclaimer:</strong> Routine care and local-edge visual convenience tool only. Not a medical device; makes zero SIDS, apnea, oxygen, or clinical claims.
      </div>
      <div id="baby-room-wall-mount"></div>
      <div class="grid-2">
        <div class="nursery-stage" style="padding:0;overflow:hidden;position:relative;">
          ${state.nurseryShutterClosed
            ? `<div style="padding:28px;text-align:center;"><div style="font-size:16px;font-weight:900;">Nursery Privacy Shutter Closed</div><p style="font-size:12.5px;opacity:0.85;">Lens and microphone muted locally.</p></div>`
            : `<img src="assets/nursery-edge-hero.webp" alt="Nursery crib local-edge view" style="width:100%;height:215px;object-fit:cover;display:block;" />`}
          <div style="padding:14px 18px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="badge" style="background:rgba(255,255,255,0.18);color:#fff;">LOCAL_EDGE_ONLY (LAN)</span>
              <button class="btn btn-sm" style="background:rgba(255,255,255,0.18);color:#fff;border-color:rgba(255,255,255,0.3);" onclick="toggleNurseryShutter()">${state.nurseryShutterClosed ? "Open Privacy Shutter" : "Close Privacy Shutter"}</button>
            </div>
            ${nurseryWaveformSvg(state.nurseryShutterClosed)}
          </div>
        </div>
        <div class="card" style="margin-bottom:0;">
          <div class="card-title"><span>Nursery Comfort &amp; Quick Care</span><span class="badge badge-info">Non-Medical</span></div>
          <div class="gauge-row">
            ${ringGaugeSvg("24.2 C", 68, "#7c3aed", "Room Temp (Demo)")}
            ${ringGaugeSvg("52%", 52, "#0ea5e9", "Humidity (Demo)")}
            ${ringGaugeSvg(`${logs.length}`, Math.min(100, logs.length * 18), "#10b981", "Logged Today")}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0;">
            <button class="btn btn-primary btn-sm" onclick="quickBabyLog('${esc(baby.id)}','feeding','Quick-logged milk feeding')">+ Feeding</button>
            <button class="btn btn-sm" onclick="quickBabyLog('${esc(baby.id)}','diaper','Quick-logged diaper change')">+ Diaper</button>
            <button class="btn btn-sm" onclick="quickBabyLog('${esc(baby.id)}','nap_start','Settled on back for nap')">+ Nap Start</button>
            <button class="btn btn-sm" onclick="quickBabyLog('${esc(baby.id)}','nap_end','Woke up from nap')">+ Nap End</button>
            <button class="btn btn-sm" onclick="quickBabyLog('${esc(baby.id)}','room_env','Parent completed visual crib check')">+ Visual Check</button>
          </div>
          <div style="padding:10px 12px;border-radius:12px;background:var(--accent-soft);font-size:12.5px;"><strong>Routine Nudge:</strong> ${esc(nudge)}</div>
        </div>
      </div>
      <div class="card"><div class="card-title"><span>Today's Nursery Care Activity Chart</span><span class="badge badge-info">Non-Medical Log</span></div><div style="height:200px;position:relative;"><canvas id="baby-routine-chart"></canvas></div></div>
    `;
    if (window.LAYKModules) {
      window.LAYKModules.renderBabyRoutineChart("baby-routine-chart", logs);
      window.LAYKModules.renderSmartRoomWall(document.getElementById("baby-room-wall-mount"), function (rm) {
        const d = getDemoState();
        d.ai_alerts.unshift({ id: `ai_rm_${Date.now().toString().slice(-4)}`, title: rm.name, detail: rm.hazardLabel, status: "open" });
        saveDemoState(d);
      });
    }
    return;
  }

  if (state.tab === "ai-coach") {
    let assessment = {
      primary_need: "hungry",
      primary_summary: "Sign in as a parent to compute live personalized routine predictions.",
      confidence: 0.62,
      ranked_needs: [
        { need: "hungry", label: "Likely Hungry / Approaching Feed Window", likelihood: 0.62, reason: "Based on typical 3.0 hr infant feeding cadence." },
        { need: "sleepy", label: "Likely Sleepy / Nap Wind-Down Window", likelihood: 0.44, reason: "Approaching typical wake window." },
      ],
      parent_coaching_steps: [
        "Check early hunger cues before crying escalates.",
        "Confirm actual need below to train your child's personalized routine model.",
      ],
      personalization: { feedback_samples: 0, helpful_rate: null, age_band: baby.age_band },
      medical_disclaimer: "Non-medical probabilistic routine guidance only. Always observe your child directly.",
    };
    if (!useLocal) {
      try { assessment = await apiFetch(`/api/parent/baby/${encodeURIComponent(baby.id)}/need-assessment`); } catch { updateConnPill(false); }
    }
    main.innerHTML = `
      ${localBannerHtml()}
      <div class="card">
        <div class="card-title"><span>AI Routine &amp; Need Predictor (${esc(baby.display_name)})</span><span class="badge badge-info">${esc(assessment.primary_need.toUpperCase())} (${Math.round((assessment.confidence || 0) * 100)}%)</span></div>
        <p style="margin:0 0 10px;"><strong>${esc(assessment.primary_summary)}</strong></p>
        <div style="font-size:12px;opacity:0.8;margin-bottom:12px;">${esc(assessment.medical_disclaimer)}</div>
        <table><thead><tr><th>Routine Need</th><th>Likelihood</th><th>Observable Basis</th></tr></thead>
        <tbody>${(assessment.ranked_needs || []).map((n) => `<tr><td><strong>${esc(n.label)}</strong></td><td>${Math.round(n.likelihood * 100)}%</td><td>${esc(n.reason)}</td></tr>`).join("")}</tbody></table>
      </div>
      <div class="grid-2">
        <div class="card">
          <div class="card-title"><span>Parent Coaching &amp; Habit Training Steps</span></div>
          <ul style="margin:0;padding-left:18px;font-size:13px;">${(assessment.parent_coaching_steps || []).map((s) => `<li style="margin-bottom:6px;">${esc(s)}</li>`).join("")}</ul>
          <div style="margin-top:12px;font-size:12px;"><strong>Confirm Actual Need (Personalizes Cadence):</strong></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
            <button class="btn btn-primary btn-sm" onclick="submitParentNeedFeedback('${esc(baby.id)}','hungry')">Confirm Hungry</button>
            <button class="btn btn-sm" onclick="submitParentNeedFeedback('${esc(baby.id)}','sleepy')">Confirm Sleepy</button>
            <button class="btn btn-sm" onclick="submitParentNeedFeedback('${esc(baby.id)}','diaper_check')">Confirm Diaper</button>
            <button class="btn btn-sm" onclick="submitParentNeedFeedback('${esc(baby.id)}','room_comfort')">Confirm Room Temp</button>
            <button class="btn btn-sm" onclick="submitParentNeedFeedback('${esc(baby.id)}','false_alarm')">False Alarm</button>
          </div>
          <div id="need-fb-status" style="margin-top:8px;font-size:12px;">Feedback samples logged: ${assessment.personalization?.feedback_samples || 0}</div>
        </div>
        <div class="card">
          <div class="card-title"><span>Local-Edge Nursery Cue Simulator (0 KB Cloud Upload)</span></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <select id="edge-sim-scenario">
              <option value="cry_and_warm_room">Cry Audio + Warm Nursery (29.4 C)</option>
              <option value="crib_exit_motion">Crib-Boundary Motion Cue</option>
              <option value="settled_sleep">Settled Quiet Sleep</option>
            </select>
            <button class="btn btn-primary btn-sm" onclick="runEdgeNurserySim('${esc(baby.id)}')">Run Local-Edge OpenCV</button>
          </div>
          <pre id="edge-sim-out" style="margin-top:10px;font-size:11.5px;overflow:auto;">Runs real local-edge OpenCV + audio energy thresholds without uploading raw media.</pre>
        </div>
      </div>
    `;
    return;
  }

  if (state.tab === "timeline") {
    main.innerHTML = `
      ${localBannerHtml()}
      <div class="card">
        <div class="card-title"><span>Log Nursery Routine Event (POST /api/parent/baby/logs)</span></div>
        <form class="form-grid" onsubmit="logBabyEvent(event, '${esc(baby.id)}')">
          <div><label>Event Type</label><select id="b-type"><option value="feeding">Feeding</option><option value="diaper">Diaper</option><option value="nap_start">Nap Start</option><option value="nap_end">Nap End</option><option value="cry_alert">Cry Alert (Test)</option><option value="room_env">Visual Crib / Room Check</option></select></div>
          <div><label>Optional Note</label><input id="b-note" placeholder="e.g. 120 ml milk, calm sleep" /></div>
          <button class="btn btn-primary" type="submit">Save Routine Log</button>
        </form>
      </div>
      <div class="card">
        <div class="card-title"><span>${esc(baby.display_name)} Routine Timeline</span></div>
        <table><thead><tr><th>Type</th><th>Note</th><th>Time</th></tr></thead><tbody>${logs.map((l) => `<tr><td><span class="badge badge-info">${esc(l.event_type)}</span></td><td>${esc(l.note)}</td><td>${esc(l.logged_at)}</td></tr>`).join("") || '<tr><td colspan="3">No logs yet.</td></tr>'}</tbody></table>
      </div>
    `;
    return;
  }

  main.innerHTML = `<div class="card"><div class="card-title"><span>Infant Profile &amp; DPDP Consent</span><span class="badge badge-ok">Verified</span></div><p><strong>${esc(baby.display_name)}</strong> (${esc(baby.age_band)})</p><button class="btn btn-sm" onclick="switchPortal('parent');switchTab('children')">Manage Children in Parent Hub</button></div>`;
}

function toggleNurseryShutter() { state.nurseryShutterClosed = !state.nurseryShutterClosed; render(); }

async function quickBabyLog(childId, type, note) {
  if (!isLocalMode()) {
    try { await apiFetch("/api/parent/baby/logs", { method: "POST", body: JSON.stringify({ child_id: childId, event_type: type, note, room_temp_c: 24.2, room_humidity_pct: 52.0 }) }); render(); return; } catch { updateConnPill(false); }
  }
  const demo = getDemoState();
  demo.baby_logs.unshift({ id: `bl_${Date.now().toString().slice(-5)}`, child_id: childId, event_type: type, note, logged_at: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
  saveDemoState(demo);
  render();
}

async function logBabyEvent(ev, childId) {
  ev.preventDefault();
  await quickBabyLog(childId, document.getElementById("b-type").value, document.getElementById("b-note").value.trim() || "Logged by parent");
}

async function actAlert(id, action, kind) {
  if (!isLocalMode()) {
    try { await apiFetch(`/api/parent/alerts/${id}/action`, { method: "POST", body: JSON.stringify({ action }) }); render(); return; } catch { updateConnPill(false); }
  }
  const demo = getDemoState();
  const arr = kind === "sos" ? demo.sos_alerts : demo.ai_alerts;
  const item = arr.find((x) => x.id === id);
  if (item) item.status = action === "resolve" ? "resolved" : "acknowledged";
  saveDemoState(demo);
  render();
}

async function addChildProfile(ev) {
  ev.preventDefault();
  const payload = { display_name: document.getElementById("ch-name").value.trim(), age_band: document.getElementById("ch-age").value, mode: document.getElementById("ch-mode").value, dpdp_verifiable_parental_consent: document.getElementById("ch-consent").checked };
  if (!isLocalMode()) { try { await apiFetch("/api/parent/children", { method: "POST", body: JSON.stringify(payload) }); render(); return; } catch { updateConnPill(false); } }
  const demo = getDemoState();
  demo.children.push({ id: `ch_${Date.now().toString().slice(-5)}`, display_name: payload.display_name, age_band: payload.age_band, mode: payload.mode, current_status_text: payload.mode === "baby_infant" ? "At Home Nursery (Local-Edge LAN)" : "Safe with Family", medical_allergy_notes: "None listed", dpdp_verifiable_parental_consent: payload.dpdp_verifiable_parental_consent, attendance: "at_home" });
  saveDemoState(demo);
  render();
}

async function addSafeZone(ev) {
  ev.preventDefault();
  const payload = {
    child_id: document.getElementById("sz-child").value,
    label: document.getElementById("sz-label").value.trim(),
    lat: 28.56 + (Math.random() * 0.04 - 0.02),
    lon: 77.36 + (Math.random() * 0.04 - 0.02),
    radius_meters: Number(document.getElementById("sz-rad").value || 200),
  };
  if (!isLocalMode()) { try { await apiFetch("/api/parent/safe-zones", { method: "POST", body: JSON.stringify(payload) }); render(); return; } catch { updateConnPill(false); } }
  const demo = getDemoState();
  demo.safe_zones.push(Object.assign({ id: `sz_${Date.now().toString().slice(-5)}` }, payload));
  saveDemoState(demo);
  render();
}

async function addPickupPerson(ev) {
  ev.preventDefault();
  const payload = { child_id: document.getElementById("pk-child").value, person_name: document.getElementById("pk-name").value.trim(), relation: document.getElementById("pk-rel").value.trim() };
  if (!isLocalMode()) { try { await apiFetch("/api/parent/pickups", { method: "POST", body: JSON.stringify(payload) }); render(); return; } catch { updateConnPill(false); } }
  const demo = getDemoState();
  demo.pickups.push(Object.assign({ id: `pk_${Date.now().toString().slice(-5)}`, verification_pin: String(Math.floor(100000 + Math.random() * 900000)) }, payload));
  saveDemoState(demo);
  render();
}

async function addEmergencyContact(ev) {
  ev.preventDefault();
  const payload = { priority: 1, name: document.getElementById("ec-name").value.trim(), relation: document.getElementById("ec-rel").value.trim(), phone: document.getElementById("ec-phone").value.trim() };
  if (!isLocalMode()) { try { await apiFetch("/api/parent/contacts", { method: "POST", body: JSON.stringify(payload) }); render(); return; } catch { updateConnPill(false); } }
  const demo = getDemoState();
  demo.contacts.push({ priority: demo.contacts.length + 1, name: payload.name, relation: payload.relation, phone: payload.phone });
  saveDemoState(demo);
  render();
}

async function downloadDpdpExport() {
  let data = null;
  if (!isLocalMode()) { try { data = await apiFetch("/api/parent/export"); } catch { updateConnPill(false); } }
  if (!data) data = { exported_at: new Date().toISOString(), standard: "DPDP Act 2023 Data Portability Export", family_id: state.user ? state.user.family_id : "fam_local", records: getDemoState() };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `dpdp-family-export-${(state.user && state.user.family_id) || "local"}.json`;
  a.click();
}

async function renderChild() {
  const main = document.getElementById("main-content");
  const demo = getDemoState();

  if (state.tab === "home") {
    main.innerHTML = `
      <div class="hero-banner">
        <div class="hero-visual-grid">
          <div>
            <h1 class="hero-title">Hi, ${esc((state.user && state.user.full_name) || "Ananya")}</h1>
            <p class="hero-sub">Your safe space. Everything here is transparent - no hidden tracking.</p>
          </div>
          <img src="assets/child-safespace-hero.webp" alt="Child safe space" class="hero-art-img" />
        </div>
      </div>
      ${localBannerHtml()}
      <div class="card" style="background:var(--accent-soft);border-color:var(--accent);">
        <strong>Location Sharing is ON (Visible to You):</strong> Your safe-zone check-ins are shared only with your parents. You can always see when sharing is active.
      </div>
      <div class="card">
        <button class="sos-hero" onclick="sendChildSos()">ONE-TOUCH CHILD SOS</button>
        <div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap;">
          <a href="tel:1098" class="btn btn-primary" style="text-decoration:none;">Call Childline 1098</a>
          <a href="tel:112" class="btn" style="text-decoration:none;">Call Emergency 112</a>
        </div>
        <div id="c-sos-out" style="margin-top:12px;font-size:13.5px;"></div>
      </div>
      <div class="card">
        <div class="card-title"><span>My Trusted Contacts</span></div>
        ${demo.contacts.map((c) => `<div style="padding:8px 0;border-bottom:1px solid var(--border);"><strong>${esc(c.name)}</strong> (${esc(c.relation)}): <a href="tel:${esc(c.phone)}">${esc(c.phone)}</a></div>`).join("")}
      </div>
    `;
    return;
  }

  if (state.tab === "mood") {
    const moods = [
      { id: "happy", emoji: "&#128522;", label: "Happy" },
      { id: "calm", emoji: "&#128524;", label: "Calm" },
      { id: "tired", emoji: "&#128564;", label: "Tired" },
      { id: "worried", emoji: "&#128543;", label: "Worried" },
      { id: "sad", emoji: "&#128546;", label: "Sad" },
      { id: "talk_to_adult", emoji: "&#128483;", label: "Talk to an Adult" },
    ];
    main.innerHTML = `
      ${localBannerHtml()}
      <div class="card">
        <div class="card-title"><span>How Are You Feeling Today? (Voluntary &amp; Non-Clinical)</span></div>
        <p style="font-size:13px;color:var(--muted);margin-top:0;">No face scanning or clinical labels. Tap only if you want to share with your parents.</p>
        <div class="mood-grid">
          ${moods.map((m) => `<button class="mood-btn" onclick="sendMood('${m.id}')"><span class="mood-emoji">${m.emoji}</span><span>${esc(m.label)}</span></button>`).join("")}
        </div>
        <div id="md-out" style="margin-top:14px;font-size:13.5px;color:var(--primary);font-weight:800;"></div>
      </div>
    `;
    return;
  }

  if (state.tab === "quests") {
    const completed = demo.quests.filter((q) => q.done).length;
    const pct = Math.round((completed / Math.max(1, demo.quests.length)) * 100);
    main.innerHTML = `
      ${localBannerHtml()}
      <div class="card">
        <div class="card-title"><span>Digital Safety Quests Progress</span><span class="badge badge-ok">${completed}/${demo.quests.length} Stars</span></div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>
      </div>
      ${demo.quests.map((x) => `
        <div class="card" style="display:flex;align-items:flex-start;gap:12px;">
          <input type="checkbox" ${x.done ? "checked" : ""} onchange="toggleQuest('${esc(x.id)}')" style="width:22px;height:22px;margin-top:2px;cursor:pointer;" />
          <div><strong>${esc(x.title)}</strong><p style="margin:5px 0 0;color:var(--muted);font-size:13.5px;">${esc(x.tip)}</p></div>
        </div>
      `).join("")}
    `;
    return;
  }

  main.innerHTML = `
    ${localBannerHtml()}
    <div class="card">
      <div class="card-title"><span>Need Help? Private Safety Report</span><span class="badge badge-info">POCSO Sec. 19 Protected</span></div>
      <p style="font-size:13px;color:var(--muted);margin-top:0;">Private from classmates and kept locked, except when a trusted adult or Safeguarding Officer must step in to keep you safe.</p>
      <form class="form-grid" onsubmit="submitChildReport(event)">
        <div><label>What happened?</label><select id="cr-cat"><option value="bullying">Bullying</option><option value="cyberbullying">Cyberbullying</option><option value="unsafe_link">Unsafe Link / Message</option><option value="other">Something made me uncomfortable</option></select></div>
        <div><label>Tell a trusted adult in your own words</label><textarea id="cr-desc" rows="3" required placeholder="You are safe to share here"></textarea></div>
        <button class="btn btn-primary" type="submit">Send Privately</button>
      </form>
      <div id="cr-out" style="margin-top:10px;font-size:13.5px;"></div>
    </div>
  `;
}

function toggleQuest(id) {
  const demo = getDemoState();
  const q = demo.quests.find((x) => x.id === id);
  if (q) q.done = !q.done;
  saveDemoState(demo);
  render();
}

async function sendChildSos() {
  const out = document.getElementById("c-sos-out");
  if (!isLocalMode()) {
    try {
      const res = await apiFetch("/api/child/sos", { method: "POST", body: JSON.stringify({ note: "Child pressed One-Touch SOS" }) });
      out.innerHTML = `<span class="badge badge-red">SOS Sent to API</span> Parents and school safeguarding officer notified. Childline: <strong>${esc(res.helpline)}</strong>.`;
      return;
    } catch { updateConnPill(false); }
  }
  const demo = getDemoState();
  demo.sos_alerts.unshift({ id: `sos_${Date.now().toString().slice(-5)}`, title: `${(state.user && state.user.full_name) || "Ananya"} pressed One-Touch Child SOS`, status: "open" });
  saveDemoState(demo);
  out.innerHTML = `<span class="badge badge-red">SOS Sent</span> Alert added to Parent Portal (Priority 1 Red). You can also dial Childline <strong>1098</strong> or <strong>112</strong>.`;
}

async function submitChildReport(ev) {
  ev.preventDefault();
  const cat = document.getElementById("cr-cat").value;
  const desc = document.getElementById("cr-desc").value.trim();
  const out = document.getElementById("cr-out");
  if (!isLocalMode()) {
    try {
      const res = await apiFetch("/api/child/report", { method: "POST", body: JSON.stringify({ category: cat, description: desc }) });
      out.textContent = `Report sent (${res.id}). Shared with: ${res.shared_with}.`;
      ev.target.reset();
      return;
    } catch { updateConnPill(false); }
  }
  const demo = getDemoState();
  const id = `sg_${Date.now().toString().slice(-5)}`;
  demo.safeguarding.unshift({ id, category: cat, description: desc, status: "open" });
  saveDemoState(demo);
  out.innerHTML = `<span class="badge badge-ok">Sent Privately</span> Case <code>${esc(id)}</code> shared with your Parent and School Safeguarding Officer.`;
  ev.target.reset();
}

async function sendMood(tag) {
  const out = document.getElementById("md-out");
  if (!isLocalMode()) { try { await apiFetch("/api/child/wellbeing", { method: "POST", body: JSON.stringify({ mood_tag: tag }) }); } catch { updateConnPill(false); } }
  const demo = getDemoState();
  demo.moods.unshift({ id: `md_${Date.now().toString().slice(-5)}`, mood_tag: tag, note: "Shared voluntarily from Child Safe Space", created_at: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
  saveDemoState(demo);
  out.textContent = `Saved your check-in: ${tag.replace(/_/g, " ")}.`;
}

async function renderSchool() {
  const main = document.getElementById("main-content");
  const demo = getDemoState();
  const useLocal = isLocalMode();
  let students = demo.children.filter((c) => c.mode !== "baby_infant");
  if (!useLocal) { try { const d = await apiFetch("/api/school/students"); if (d.students && d.students.length) students = d.students; } catch { updateConnPill(false); } }

  if (state.tab === "overview") {
    let ov = null;
    if (!useLocal) { try { ov = await apiFetch("/api/school/overview"); } catch { updateConnPill(false); } }
    const checkedIn = students.filter((s) => s.attendance === "checked_in").length;
    const mismatches = ov ? ov.pickup_mismatches : demo.pickup_events.filter((e) => e.result !== "APPROVED").length;
    main.innerHTML = `
      <div class="hero-banner">
        <div>
          <h1 class="hero-title">School Safety Operations (${esc((ov && ov.school_id) || (state.user && state.user.school_id) || "sch_lotus_01")})</h1>
          <p class="hero-sub">Signed in as ${esc((state.user && state.user.full_name) || "Meera Sharma (Family Preview)")} (${esc((state.user && state.user.role) || roleForPortal(state.portal))})</p>
        </div>
        <button class="btn" style="background:rgba(255,255,255,0.18);color:#fff;border-color:rgba(255,255,255,0.35);" onclick="doLogout()">Sign Out</button>
      </div>
      ${localBannerHtml()}
      <div class="grid-cards">
        <div class="card" style="margin:0;"><div style="font-size:12px;color:var(--muted);font-weight:800;">ENROLLED STUDENTS</div><div style="font-size:30px;font-weight:900;margin-top:4px;">${(ov && ov.enrolled_students) || students.length}</div></div>
        <div class="card" style="margin:0;"><div style="font-size:12px;color:var(--muted);font-weight:800;">CHECKED IN TODAY</div><div style="font-size:30px;font-weight:900;margin-top:4px;color:var(--ok);">${checkedIn}</div></div>
        <div class="card" style="margin:0;"><div style="font-size:12px;color:var(--muted);font-weight:800;">REGISTERED BUSES</div><div style="font-size:30px;font-weight:900;margin-top:4px;">${(ov && ov.buses_registered) || demo.buses.length}</div></div>
        <div class="card" style="margin:0;"><div style="font-size:12px;color:var(--muted);font-weight:800;">GATE PIN MISMATCHES</div><div style="font-size:30px;font-weight:900;margin-top:4px;color:var(--danger);">${mismatches}</div></div>
      </div>
    `;
    return;
  }

  if (state.tab === "students") {
    main.innerHTML = `
      ${localBannerHtml()}
      <div class="card">
        <div class="card-title"><span>Student Attendance Roster (POST /api/school/attendance)</span></div>
        <table><thead><tr><th>Student</th><th>Status</th><th>Medical / Allergy Notes</th><th>Action</th></tr></thead><tbody>
        ${students.map((s) => `<tr><td><strong>${esc(s.display_name)}</strong><div><code>${esc(s.id)}</code></div></td><td><span class="badge ${s.attendance === "checked_in" ? "badge-ok" : "badge-info"}">${esc(s.attendance || "checked_in")}</span></td><td>${esc(s.medical_allergy_notes || "None")}</td><td><button class="btn btn-sm" onclick="toggleStudentAttendance('${esc(s.id)}', '${s.attendance === "checked_in" ? "check_out" : "check_in"}')">${s.attendance === "checked_in" ? "Mark Checked Out" : "Mark Checked In"}</button></td></tr>`).join("")}
        </tbody></table>
      </div>
    `;
    return;
  }

  if (state.tab === "gate") {
    main.innerHTML = `
      ${localBannerHtml()}
      <div class="card">
        <div class="card-title"><span>Gate Pickup PIN Verification Terminal (POST /api/school/pickup-gate/verify)</span></div>
        <p style="font-size:13px;color:var(--muted);margin-top:0;">Validates 6-digit guardian PINs against Parent Portal authorizations. Any mismatch blocks handover and alerts the parent.</p>
        <form class="form-grid" onsubmit="verifyGatePin(event)">
          <div><label>Select Student</label><select id="g-child">${students.map((s) => `<option value="${esc(s.id)}">${esc(s.display_name)} (${esc(s.id)})</option>`).join("")}</select></div>
          <div><label>6-Digit Guardian PIN (Demo valid PINs: 482910 or 739104)</label><input id="g-pin" placeholder="Enter 6-digit PIN" maxlength="6" required /></div>
          <button class="btn btn-primary" type="submit">Verify Handover</button>
        </form>
        <div id="g-out" style="margin-top:14px;font-size:14px;"></div>
      </div>
    `;
    return;
  }

  if (state.tab === "transport") {
    let buses = demo.buses;
    if (!useLocal) { try { const d = await apiFetch("/api/school/transport"); if (d.buses) buses = d.buses; } catch { updateConnPill(false); } }
    main.innerHTML = `${localBannerHtml()}<div class="card"><div class="card-title"><span>School Bus Corridor &amp; Crossing Greyspots</span><span class="badge badge-amber">AIS-140 Awaiting Credentials</span></div><div id="school-bus-map" class="map-box" style="height:280px;"></div></div><div class="card"><div class="card-title"><span>School Bus Fleet (AIS-140 NavIC+4G)</span></div><table><thead><tr><th>Route</th><th>Vehicle Reg</th><th>GPS Adapter</th></tr></thead><tbody>${buses.map((b) => `<tr><td><strong>${esc(b.route_name)}</strong></td><td><code>${esc(b.vehicle_reg)}</code></td><td><span class="badge badge-amber">${esc(b.gps_adapter_status)}</span></td></tr>`).join("")}</tbody></table></div>`;
    if (window.LAYKModules) window.LAYKModules.renderSchoolBusCorridorMap("school-bus-map");
    return;
  }

  if (state.tab === "safeguarding") {
    let cases = demo.safeguarding;
    if (!useLocal) { try { const d = await apiFetch("/api/school/safeguarding"); cases = d.cases || cases; } catch { updateConnPill(false); } }
    main.innerHTML = `${localBannerHtml()}<div class="card"><div class="card-title"><span>School Safeguarding Case Queue</span></div>${cases.map((c) => `<div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;"><div><strong>${esc(c.category)}</strong>: ${esc(c.description)} <span class="badge badge-amber">${esc(c.status)}</span></div>${c.status !== "resolved" ? `<button class="btn btn-sm" onclick="resolveSafeguarding('${esc(c.id)}')">Mark Resolved</button>` : ""}</div>`).join("") || "<p>No open cases.</p>"}</div>`;
    return;
  }

  let logs = demo.audit_logs;
  if (!useLocal) { try { const d = await apiFetch("/api/school/audit"); logs = d.audit_logs || logs; } catch { updateConnPill(false); } }
  main.innerHTML = `${localBannerHtml()}<div class="card"><div class="card-title"><span>Immutable School Audit Trail</span></div><table><thead><tr><th>Action</th><th>Detail</th><th>Entry Hash</th></tr></thead><tbody>${logs.map((a) => `<tr><td><code>${esc(a.action)}</code></td><td>${esc(a.detail || "-")}</td><td><code>${esc(String(a.entry_hash || "").slice(0, 16))}...</code></td></tr>`).join("")}</tbody></table></div>`;
}

async function toggleStudentAttendance(id, eventType) {
  if (!isLocalMode()) { try { await apiFetch("/api/school/attendance", { method: "POST", body: JSON.stringify({ child_id: id, event_type: eventType }) }); render(); return; } catch { updateConnPill(false); } }
  const demo = getDemoState();
  const s = demo.children.find((c) => c.id === id);
  if (s) {
    s.attendance = eventType === "check_in" ? "checked_in" : "checked_out";
    s.current_status_text = s.attendance === "checked_in" ? "Checked In at School Campus" : "Checked Out with Verified Guardian";
    demo.audit_logs.unshift({ action: "ATTENDANCE_UPDATED", detail: `${s.display_name} -> ${s.attendance}`, entry_hash: await computeSha256Hex(`${id}:${s.attendance}:${Date.now()}`) });
    saveDemoState(demo);
  }
  render();
}

function resolveSafeguarding(id) {
  const demo = getDemoState();
  const c = demo.safeguarding.find((x) => x.id === id);
  if (c) c.status = "resolved";
  saveDemoState(demo);
  render();
}

async function verifyGatePin(ev) {
  ev.preventDefault();
  const childId = document.getElementById("g-child").value;
  const enteredPin = document.getElementById("g-pin").value.trim();
  const out = document.getElementById("g-out");
  if (!isLocalMode()) {
    try {
      const res = await apiFetch("/api/school/pickup-gate/verify", { method: "POST", body: JSON.stringify({ child_id: childId, entered_pin: enteredPin }) });
      out.innerHTML = res.approved
        ? `<div class="pickup-pass" style="border-color:#16a34a;background:#dcfce7;"><div><span class="badge badge-ok">APPROVED</span> <strong>${esc(res.matched_person)}</strong> verified for handover.</div></div>`
        : `<div class="pickup-pass" style="border-color:#e11d48;background:#ffe4e6;"><div><span class="badge badge-red">BLOCKED</span> PIN mismatch logged and parent alerted!</div></div>`;
      return;
    } catch { updateConnPill(false); }
  }
  const demo = getDemoState();
  const match = demo.pickups.find((p) => p.verification_pin === enteredPin);
  const ts = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (match) {
    demo.pickup_events.unshift({ id: `pe_${Date.now().toString().slice(-5)}`, result: "APPROVED", matched_person: `${match.person_name} (${match.relation})`, child_id: childId, created_at: ts });
    demo.audit_logs.unshift({ action: "GATE_PICKUP_APPROVED", detail: `${match.person_name} verified for ${childId}`, entry_hash: await computeSha256Hex(`ok:${childId}:${ts}`) });
    saveDemoState(demo);
    out.innerHTML = `<div class="pickup-pass" style="border-color:#16a34a;background:#dcfce7;"><div><span class="badge badge-ok">APPROVED</span> Verified guardian: <strong>${esc(match.person_name)}</strong> (${esc(match.relation)})</div></div>`;
  } else {
    demo.pickup_events.unshift({ id: `pe_${Date.now().toString().slice(-5)}`, result: "MISMATCH_BLOCKED", matched_person: null, child_id: childId, created_at: ts });
    demo.ai_alerts.unshift({ id: `ai_${Date.now().toString().slice(-5)}`, title: "School Gate Pickup PIN Mismatch Blocked", detail: `Invalid PIN entered at school gate for ${childId} at ${ts}. Handover blocked.`, status: "open" });
    demo.audit_logs.unshift({ action: "GATE_PICKUP_MISMATCH_BLOCKED", detail: `Blocked invalid PIN for ${childId}`, entry_hash: await computeSha256Hex(`blk:${childId}:${ts}`) });
    saveDemoState(demo);
    out.innerHTML = `<div class="pickup-pass" style="border-color:#e11d48;background:#ffe4e6;"><div><span class="badge badge-red">BLOCKED</span> Invalid PIN! Handover blocked, audit logged, and parent alerted.</div></div>`;
  }
}

async function render() {
  destroyMap();
  renderNav();
  const main = document.getElementById("main-content");
  const authBtn = document.getElementById("btn-auth-modal");
  if (authBtn) authBtn.textContent = (state.user && state.token) ? `${state.user.full_name.split(" ")[0]} (Account)` : "Sign In (PIN)";
  if (state.showAuthPanel) {
    const isSignup = state.authMode === "signup";
    const pending = state.pendingSignup;
    const prePhone = pending ? pending.phone : "";
    const prePin = pending ? pending.pin : "";
    const portalLabel = state.portal === "baby" ? "Baby & Infant Nursery Hub" : `${state.portal} portal`;
    main.innerHTML = `
      <div class="hero-banner">
        <div>
          <h1 class="hero-title">${pending ? "Complete Quick Sign-Up" : isSignup ? "Create Account & Set 4-Digit PIN" : "Welcome to Look After Your Kids"}</h1>
          <p class="hero-sub">Sign in to ${esc(portalLabel)} with your 10-digit mobile number &amp; 4-digit PIN, or launch the 1-Click Interactive Preview.</p>
        </div>
        <button class="btn" style="background:#fff;color:var(--primary);" onclick="openAuthView()">Back to ${esc(state.portal.toUpperCase())} View</button>
      </div>
      <div class="card">
        <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm ${!isSignup ? "btn-primary" : ""}" onclick="setAuthMode('login')">Sign In</button>
          <button type="button" class="btn btn-sm ${isSignup ? "btn-primary" : ""}" onclick="setAuthMode('signup')">New User? Set 4-Digit PIN</button>
        </div>
        ${pending ? `<div style="background:var(--accent-soft);border:1px solid var(--accent);padding:10px 12px;border-radius:12px;font-size:13px;margin-bottom:12px;">No account found for <strong>+91 ${esc(prePhone)}</strong>. We kept your mobile number and 4-digit PIN ready - just enter your name below to sign up and sign in right away.</div>` : ""}
        <form class="form-grid" onsubmit="doPhoneAuth(event)">
          <div><label>Mobile Number (10 digits)</label><input id="l-phone" type="tel" inputmode="numeric" maxlength="14" value="${esc(prePhone)}" placeholder="9876543210" ${pending ? "readonly" : ""} required /></div>
          <div><label>4-Digit PIN</label><input id="l-pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" value="${esc(prePin)}" placeholder="4 digits (e.g. 1234)" ${pending ? "readonly" : ""} required /></div>
          ${isSignup ? `<div><label>Full Name</label><input id="l-name" type="text" placeholder="Enter your full name" autofocus required /></div>` : ""}
          ${isSignup && !pending ? `<div><label>Confirm 4-Digit PIN</label><input id="l-pin2" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" placeholder="Re-enter 4-digit PIN" required /></div>` : ""}
          <button class="btn btn-primary" type="submit">${pending ? "Complete Quick Sign-Up & Sign In" : isSignup ? "Create Account & Set PIN" : "Sign In with Mobile + PIN"}</button>
          ${pending ? `<button type="button" class="btn btn-sm" onclick="setAuthMode('login')">Use a Different Number</button>` : ""}
          <div id="l-err" style="color:var(--danger);font-size:13px;"></div>
        </form>
      </div>
    `;
    return;
  }

  try {
    if (state.portal === "parent") await renderParent();
    else if (state.portal === "baby") await renderBabyPortal();
    else if (state.portal === "child") await renderChild();
    else await renderSchool();
  } catch (e) {
    main.innerHTML = `<div class="card">${esc(e.message)}</div>`;
  }
}

async function submitParentNeedFeedback(childId, confirmedNeed) {
  const el = document.getElementById("need-fb-status");
  if (el) el.textContent = "Saving parent confirmation...";
  try {
    const res = await apiFetch(`/api/parent/baby/${encodeURIComponent(childId)}/need-feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmed_need: confirmedNeed, was_helpful: confirmedNeed !== "false_alarm" }),
    });
    if (el) el.textContent = `Confirmed '${res.confirmed_need}' saved (${res.id}). Personalizing routine cadence.`;
  } catch (e) {
    if (el) el.textContent = "Sign in as a parent to save routine personalization feedback: " + e.message;
  }
}

async function runEdgeNurserySim(childId) {
  const out = document.getElementById("edge-sim-out");
  const scenario = document.getElementById("edge-sim-scenario")?.value || "cry_and_warm_room";
  if (out) out.textContent = "Running local-edge OpenCV nursery cue check...";
  try {
    const res = await apiFetch(`/api/parent/baby/${encodeURIComponent(childId)}/edge-simulate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario }),
    });
    if (out) out.textContent = JSON.stringify(res, null, 2);
  } catch (e) {
    if (out) out.textContent = "Sign in as a parent to run live local-edge simulation: " + e.message;
  }
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
checkApiHealth().finally(() => render());
