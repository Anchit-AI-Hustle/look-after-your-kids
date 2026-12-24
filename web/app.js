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
  apiOnline: null,
  nurseryShutterClosed: false,
  mapInstance: null,
};

const TABS = {
  parent: [
    { id: "overview", label: "Family Overview" },
    { id: "children", label: "Children & DPDP" },
    { id: "zones", label: "Safe Zones Map" },
    { id: "transport", label: "School Transport" },
    { id: "pickups", label: "Authorized Pickups" },
    { id: "alerts", label: "SOS vs AI Alerts" },
    { id: "safeguarding", label: "Safeguarding" },
    { id: "wellbeing", label: "Wellbeing" },
    { id: "contacts", label: "Contacts & Export" },
  ],
  baby: [
    { id: "nursery", label: "Nursery Camera & Quick Log" },
    { id: "timeline", label: "Feeding / Diaper / Nap Log" },
    { id: "profiles", label: "Baby Profile & Consent" },
  ],
  child: [
    { id: "home", label: "My Safe Home" },
    { id: "report", label: "Need Help Report" },
    { id: "mood", label: "Mood Check-In" },
    { id: "quests", label: "Safety Quests" },
  ],
  school: [
    { id: "overview", label: "School Overview" },
    { id: "students", label: "Students & Attendance" },
    { id: "gate", label: "Pickup Gate PIN" },
    { id: "transport", label: "Bus Fleet" },
    { id: "safeguarding", label: "Safeguarding Queue" },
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
      { id: "sz_01", label: "Home (Sector 50, Noida)", lat: 28.5721, lon: 77.3622, radius_meters: 250 },
      { id: "sz_02", label: "Lotus Valley School Campus", lat: 28.5458, lon: 77.3812, radius_meters: 300 },
      { id: "sz_03", label: "Grandparents House", lat: 28.5892, lon: 77.3490, radius_meters: 200 },
    ],
    buses: [
      { id: "bus_01", route_name: "Route 14 - Sector 50 Express", vehicle_reg: "UP-16-BT-4821", gps_adapter_status: "awaiting_authorized_credentials (AIS-140 NavIC+4G)" },
      { id: "bus_02", route_name: "Route 07 - Expressway Link", vehicle_reg: "UP-16-BT-2190", gps_adapter_status: "awaiting_authorized_credentials (AIS-140 NavIC+4G)" },
    ],
    pickups: [
      { id: "pk_01", person_name: "Meera Sharma", relation: "Mother", verification_pin: "482910" },
      { id: "pk_02", person_name: "Rajesh Sharma", relation: "Grandfather", verification_pin: "739104" },
    ],
    pickup_events: [
      { id: "pe_01", result: "APPROVED", matched_person: "Meera Sharma", child_id: "ch_kid_01", created_at: "Yesterday 02:15 PM" },
    ],
    sos_alerts: [],
    ai_alerts: [
      { id: "ai_01", title: "Nursery Sound Spike (Local-Edge Test)", detail: "Sustained cry-band audio detected locally for 22s. Visual check suggested.", status: "open" },
    ],
    safeguarding: [
      { id: "sg_01", category: "bus_stop_safety", description: "Requesting school marshal presence near Gate 2 crossing during dispersal.", status: "in_review" },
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
    pill.textContent = "Live API Connected";
    pill.className = "conn-pill live";
  } else {
    pill.textContent = "Local Interactive Preview (Demo Data)";
    pill.className = "conn-pill local";
  }
}

async function checkApiHealth() {
  try {
    const res = await fetch(`${API_BASE}/api/health`, { method: "GET" });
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
  return `<div class="card" style="border-color:var(--amber);background:var(--amber-soft);padding:12px 16px;font-size:13px;"><strong>Local Interactive Mode (Backend Offline - Demo Data, Not Live Feeds):</strong> Every portal, safe-zone map, nursery log, SOS button, and gate PIN verifier works interactively in browser storage until the FastAPI backend is live.</div>`;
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
  if (state.mapInstance) {
    state.mapInstance.remove();
    state.mapInstance = null;
  }
}

function switchPortal(p) {
  state.portal = p;
  state.tab = TABS[p][0].id;
  document.body.className = `portal-${p}`;
  const subMap = {
    parent: "Parent Family Safety, Safe Zones & DPDP Consent Portal",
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

function switchTab(id) {
  state.tab = id;
  render();
}

function renderNav() {
  const list = TABS[state.portal] || TABS.parent;
  document.getElementById("sidebar").innerHTML = list.map((t) => `<button class="nav-item ${state.tab === t.id ? "active" : ""}" onclick="switchTab('${t.id}')">${esc(t.label)}</button>`).join("");
  document.getElementById("mobile-nav").innerHTML = list.slice(0, 5).map((t) => `<button class="${state.tab === t.id ? "active" : ""}" onclick="switchTab('${t.id}')">${esc(t.label.split(" ")[0])}</button>`).join("");
}

function setAuthMode(mode) {
  state.authMode = mode;
  if (mode === "login") state.pendingSignup = null;
  render();
}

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

async function hashLocalPin(key, pin) {
  return computeSha256Hex(`layk_pin_v1:${key}:${pin}`);
}

function getLocalPinStore() {
  try { return JSON.parse(localStorage.getItem("layk_local_pin_users") || "{}"); } catch { return {}; }
}

function saveLocalPinStore(store) {
  localStorage.setItem("layk_local_pin_users", JSON.stringify(store));
}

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
  const fullNameEl = document.getElementById("l-name");
  const fullName = fullNameEl ? fullNameEl.value.trim() : "";
  const role = roleForPortal(state.portal);

  if (phone.length !== 10) {
    errEl.textContent = "Please enter a valid 10-digit mobile number.";
    return;
  }
  if (!/^\d{4}$/.test(pin)) {
    errEl.textContent = "PIN must be exactly 4 digits.";
    return;
  }
  if (isSignup && !pending) {
    const pin2 = String((document.getElementById("l-pin2") || {}).value || "").trim();
    if (pin !== pin2) {
      errEl.textContent = "Both 4-digit PIN entries must match.";
      return;
    }
  }

  const endpoint = isSignup ? "/api/auth/phone-signup" : "/api/auth/phone-login";
  const payload = isSignup
    ? { phone, pin, full_name: fullName || `User ${phone.slice(-4)}`, role }
    : { phone, pin };

  try {
    const data = await apiFetch(endpoint, { method: "POST", body: JSON.stringify(payload) });
    state.token = data.access_token;
    state.user = data.user;
    state.pendingSignup = null;
    state.authMode = "login";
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
    if (!isNetworkErr) {
      errEl.textContent = msg;
      return;
    }
    updateConnPill(false);
    const store = getLocalPinStore();
    const key = `${role}:${phone}`;
    const pinHash = await hashLocalPin(key, pin);
    if (!isSignup) {
      const rec = store[key];
      if (!rec) {
        state.pendingSignup = { phone, pin };
        state.authMode = "signup";
        render();
        return;
      }
      if (rec.pin_hash !== pinHash) {
        errEl.textContent = "Incorrect 4-digit PIN for this mobile number.";
        return;
      }
    } else {
      if (store[key]) {
        errEl.textContent = "This mobile number already has a PIN for this portal. Switch to Sign In.";
        return;
      }
      store[key] = {
        id: `local_${role}_${phone}`,
        phone,
        full_name: fullName || `User ${phone.slice(-4)}`,
        role,
        family_id: role === "parent" || role === "child" ? `fam_${phone.slice(-6)}` : null,
        school_id: role === "school_admin" ? "sch_lotus_01" : null,
        pin_hash: pinHash,
        local_only: true,
      };
      saveLocalPinStore(store);
    }
    const rec = store[key];
    state.token = `local_pin_${key}`;
    state.user = {
      id: rec.id,
      phone: rec.phone,
      full_name: rec.full_name,
      role: rec.role,
      family_id: rec.family_id,
      school_id: rec.school_id,
      local_only: true,
    };
    state.pendingSignup = null;
    state.authMode = "login";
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

function initSafeZonesMap(zones) {
  const el = document.getElementById("zones-map");
  if (!el || typeof L === "undefined") return;
  destroyMap();
  const center = zones.length ? [zones[0].lat, zones[0].lon] : [28.5721, 77.3622];
  const map = L.map("zones-map", { minZoom: 3, maxZoom: 19 }).setView(center, 13);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors",
  }).addTo(map);
  zones.forEach((z) => {
    L.circle([z.lat, z.lon], {
      color: "#16a34a",
      fillColor: "#22c55e",
      fillOpacity: 0.2,
      radius: Number(z.radius_meters || 200),
    }).addTo(map).bindPopup(`<strong>${esc(z.label)}</strong><br/>Safe Zone Radius: ${esc(z.radius_meters)}m`);
    L.marker([z.lat, z.lon]).addTo(map).bindPopup(`<strong>${esc(z.label)}</strong>`);
  });
  state.mapInstance = map;
}

async function renderParent() {
  const main = document.getElementById("main-content");
  const demo = getDemoState();
  const useLocal = isLocalMode();

  if (state.tab === "overview") {
    let ov = null;
    if (!useLocal) {
      try { ov = await apiFetch("/api/parent/overview"); } catch { updateConnPill(false); }
    }
    if (!ov) {
      ov = {
        children: demo.children,
        sos_count: demo.sos_alerts.filter((a) => a.status !== "resolved").length,
        ai_risk_count: demo.ai_alerts.filter((a) => a.status !== "resolved").length,
      };
    }
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Family Safety Overview</h1>
          <p class="page-sub">Signed in as ${esc(state.user.full_name)} | Isolated Family Tenant: <code>${esc(state.user.family_id || "fam_local")}</code></p>
        </div>
        <button class="btn btn-sm" onclick="doLogout()">Sign Out</button>
      </div>
      ${localBannerHtml()}
      <div class="grid">
        ${ov.children.map((c) => `
          <div class="card" style="margin:0;">
            <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px;">
              <div class="avatar">${esc((c.display_name || "C").slice(0, 2).toUpperCase())}</div>
              <div>
                <h3 style="margin:0;">${esc(c.display_name)}</h3>
                <span class="badge ${c.mode === "baby_infant" ? "badge-info" : "badge-ok"}">${esc(c.mode)}</span>
              </div>
            </div>
            <p style="margin:0 0 10px;color:var(--muted);font-size:13px;">${esc(c.current_status_text)}</p>
            ${c.mode === "baby_infant" ? `<button class="btn btn-primary btn-sm" onclick="switchPortal('baby')">Open Baby Nursery Hub</button>` : `<button class="btn btn-sm" onclick="switchTab('zones')">View Safe Zones</button>`}
          </div>
        `).join("")}
      </div>
      <div class="card" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div>
          <strong>Active Alert Triage:</strong>
          <span class="badge badge-red" style="margin-left:8px;">Child SOS: ${ov.sos_count}</span>
          <span class="badge badge-amber" style="margin-left:6px;">AI / Sensor Risk: ${ov.ai_risk_count}</span>
        </div>
        <button class="btn btn-sm" onclick="switchTab('alerts')">Review Alerts</button>
      </div>
    `;
    return;
  }

  if (state.tab === "children") {
    let kids = demo.children;
    if (!useLocal) {
      try { const d = await apiFetch("/api/parent/children"); kids = d.children || kids; } catch { updateConnPill(false); }
    }
    main.innerHTML = `
      <div class="page-header"><div><h1 class="page-title">Children &amp; DPDP Act 2023 Consent Manager</h1><p class="page-sub">Verifiable parental consent (DPDP Act Section 9) is mandatory before storing any child profile. Zero ad profiling.</p></div></div>
      ${localBannerHtml()}
      <div class="card">
        <table><thead><tr><th>Child</th><th>Age Band</th><th>Mode</th><th>DPDP Sec. 9 Consent</th></tr></thead><tbody>
        ${kids.map((c) => `<tr><td><strong>${esc(c.display_name)}</strong></td><td>${esc(c.age_band)}</td><td><code>${esc(c.mode)}</code></td><td><span class="badge badge-ok">${c.dpdp_verifiable_parental_consent ? "Verified" : "Missing"}</span></td></tr>`).join("")}
        </tbody></table>
      </div>
      <div class="card">
        <div class="card-title"><span>Add Child / Baby Profile</span></div>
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
    if (!useLocal) {
      try { const d = await apiFetch("/api/parent/safe-zones"); if (d.safe_zones && d.safe_zones.length) zones = d.safe_zones; } catch { updateConnPill(false); }
    }
    main.innerHTML = `
      <div class="page-header"><div><h1 class="page-title">Transparent Safe Zones Map</h1><p class="page-sub">Children always see a visible sharing banner. Zero covert or stalkerware tracking.</p></div></div>
      ${localBannerHtml()}
      <div class="card"><div id="zones-map" class="map-box"></div></div>
      <div class="grid-2">
        <div class="card" style="margin-bottom:0;">
          <div class="card-title"><span>Active Safe Zones</span></div>
          ${zones.map((z) => `<div style="padding:8px 0;border-bottom:1px solid var(--border);"><strong>${esc(z.label)}</strong> <span class="badge badge-ok">${esc(z.radius_meters)}m radius</span></div>`).join("")}
        </div>
        <div class="card" style="margin-bottom:0;">
          <div class="card-title"><span>Add Safe Zone Geofence</span></div>
          <form class="form-grid" onsubmit="addSafeZone(event)">
            <div><label>Zone Label</label><input id="sz-label" placeholder="e.g. Tuition Centre / Park" required /></div>
            <div><label>Radius (meters, min 100m for iOS/Android accuracy)</label><input id="sz-rad" type="number" min="100" max="2000" value="200" required /></div>
            <button class="btn btn-primary" type="submit">Add Safe Zone to Map</button>
          </form>
        </div>
      </div>
    `;
    initSafeZonesMap(zones);
    return;
  }

  if (state.tab === "transport") {
    let buses = demo.buses;
    if (!useLocal) {
      try { const d = await apiFetch("/api/parent/transport"); if (d.buses) buses = d.buses; } catch { updateConnPill(false); }
    }
    main.innerHTML = `
      <div class="page-header"><div><h1 class="page-title">School Bus &amp; Transport Tracker</h1><p class="page-sub">CMVR Rule 125H AIS-140 NavIC+4G adapter status: <strong>awaiting_authorized_credentials</strong>.</p></div></div>
      ${localBannerHtml()}
      <div class="card"><table><thead><tr><th>Route</th><th>Vehicle Reg</th><th>GPS Adapter Status</th></tr></thead><tbody>${buses.map((b) => `<tr><td><strong>${esc(b.route_name)}</strong></td><td><code>${esc(b.vehicle_reg)}</code></td><td><span class="badge badge-amber">${esc(b.gps_adapter_status)}</span></td></tr>`).join("")}</tbody></table></div>
    `;
    return;
  }

  if (state.tab === "pickups") {
    let pickups = demo.pickups;
    let events = demo.pickup_events;
    if (!useLocal) {
      try { const d = await apiFetch("/api/parent/pickups"); pickups = d.authorized_pickups || pickups; events = d.pickup_events || events; } catch { updateConnPill(false); }
    }
    main.innerHTML = `
      <div class="page-header"><div><h1 class="page-title">Authorized Pickup Persons &amp; Gate PINs</h1><p class="page-sub">School gate staff must verify these 6-digit PINs before handing over your child.</p></div></div>
      ${localBannerHtml()}
      <div class="grid-2">
        <div class="card" style="margin-bottom:0;">
          <div class="card-title"><span>Authorized Guardians</span></div>
          <table><thead><tr><th>Name</th><th>Relation</th><th>6-Digit Gate PIN</th></tr></thead><tbody>${pickups.map((p) => `<tr><td><strong>${esc(p.person_name)}</strong></td><td>${esc(p.relation)}</td><td><code>${esc(p.verification_pin)}</code></td></tr>`).join("")}</tbody></table>
        </div>
        <div class="card" style="margin-bottom:0;">
          <div class="card-title"><span>Authorize New Guardian</span></div>
          <form class="form-grid" onsubmit="addPickupPerson(event)">
            <div><label>Full Name</label><input id="pk-name" placeholder="e.g. Priya Verma" required /></div>
            <div><label>Relation</label><input id="pk-rel" placeholder="e.g. Aunt / Driver" required /></div>
            <button class="btn btn-primary" type="submit">Generate 6-Digit Pickup PIN</button>
          </form>
        </div>
      </div>
      <div class="card">
        <div class="card-title"><span>Recent School Gate Handover Events</span></div>
        ${events.map((e) => `<div style="padding:7px 0;border-bottom:1px solid var(--border);"><span class="badge ${e.result === "APPROVED" ? "badge-ok" : "badge-red"}">${esc(e.result)}</span> <strong>${esc(e.matched_person || "MISMATCH BLOCKED")}</strong> (${esc(e.created_at)})</div>`).join("") || "<p>No gate events yet.</p>"}
      </div>
    `;
    return;
  }

  if (state.tab === "alerts") {
    let sos = demo.sos_alerts;
    let ai = demo.ai_alerts;
    if (!useLocal) {
      try { const d = await apiFetch("/api/parent/alerts"); sos = d.child_sos_alerts || sos; ai = d.ai_sensor_risk_alerts || ai; } catch { updateConnPill(false); }
    }
    main.innerHTML = `
      <div class="page-header"><div><h1 class="page-title">Child SOS (Red) vs AI / Sensor Risk (Amber)</h1><p class="page-sub">Child-initiated SOS alerts always override AI/sensor cues.</p></div></div>
      ${localBannerHtml()}
      <div class="card">
        <div class="card-title"><span style="color:var(--danger);">Priority 1: Child-Initiated SOS</span><span class="badge badge-red">${sos.filter((a) => a.status !== "resolved").length} Open</span></div>
        ${sos.length ? sos.map((a) => `<div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;"><div><strong>${esc(a.title)}</strong> <span class="badge ${a.status === "resolved" ? "badge-ok" : "badge-red"}">${esc(a.status)}</span></div>${a.status !== "resolved" ? `<button class="btn btn-sm" onclick="actAlert('${esc(a.id)}','resolve','sos')">Resolve</button>` : ""}</div>`).join("") : "<p style='color:var(--muted);'>No active Child SOS alerts. Test from Child Safe Space to see it appear here immediately.</p>"}
      </div>
      <div class="card">
        <div class="card-title"><span style="color:var(--amber);">Priority 2: AI / Sensor Risk Cues (Parent Check Required)</span></div>
        ${ai.length ? ai.map((a) => `<div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;"><div><strong>${esc(a.title)}</strong>: ${esc(a.detail)} <span class="badge ${a.status === "resolved" ? "badge-ok" : "badge-amber"}">${esc(a.status)}</span></div>${a.status !== "resolved" ? `<div><button class="btn btn-sm" onclick="actAlert('${esc(a.id)}','acknowledge','ai')">Acknowledge</button> <button class="btn btn-sm" onclick="actAlert('${esc(a.id)}','resolve','ai')">Resolve</button></div>` : ""}</div>`).join("") : "<p>No AI/sensor risk alerts.</p>"}
      </div>
    `;
    return;
  }

  if (state.tab === "safeguarding") {
    let cases = demo.safeguarding;
    if (!useLocal) {
      try { const d = await apiFetch("/api/parent/safeguarding"); cases = d.cases || cases; } catch { updateConnPill(false); }
    }
    main.innerHTML = `<div class="page-header"><div><h1 class="page-title">Confidential Safeguarding Cases</h1><p class="page-sub">Visible only to parents and the school's designated Safeguarding Officer (POCSO Sec. 23 identity protection).</p></div></div>${localBannerHtml()}<div class="card">${cases.map((c) => `<div style="padding:10px 0;border-bottom:1px solid var(--border);"><strong>${esc(c.category)}</strong>: ${esc(c.description)} <span class="badge badge-amber">${esc(c.status)}</span></div>`).join("") || "<p>No open safeguarding cases.</p>"}</div>`;
    return;
  }

  if (state.tab === "wellbeing") {
    let moods = demo.moods;
    if (!useLocal) {
      try { const d = await apiFetch("/api/parent/wellbeing"); moods = d.checkins || moods; } catch { updateConnPill(false); }
    }
    main.innerHTML = `<div class="page-header"><div><h1 class="page-title">Voluntary Mood Check-In History</h1><p class="page-sub">Non-clinical, child-initiated check-ins only. No emotion scanning or biometric inference.</p></div></div>${localBannerHtml()}<div class="card">${moods.map((m) => `<div style="padding:9px 0;border-bottom:1px solid var(--border);"><span class="badge badge-info">${esc(m.mood_tag)}</span> ${esc(m.note || "")} <span style="color:var(--muted);font-size:12px;">(${esc(m.created_at || "recent")})</span></div>`).join("") || "<p>No check-ins recorded yet.</p>"}</div>`;
    return;
  }

  let contacts = demo.contacts;
  if (!useLocal) {
    try { const d = await apiFetch("/api/parent/contacts"); contacts = d.contacts || contacts; } catch { updateConnPill(false); }
  }
  main.innerHTML = `
    <div class="page-header"><div><h1 class="page-title">Emergency Contacts &amp; DPDP Data Portability</h1><p class="page-sub">Export all isolated family records anytime under DPDP Act 2023.</p></div></div>
    ${localBannerHtml()}
    <div class="grid-2">
      <div class="card" style="margin-bottom:0;">
        <div class="card-title"><span>Trusted Emergency Contacts</span></div>
        ${contacts.map((c) => `<div style="padding:8px 0;border-bottom:1px solid var(--border);">#${esc(c.priority)} <strong>${esc(c.name)}</strong> (${esc(c.relation)}): <a href="tel:${esc(c.phone)}">${esc(c.phone)}</a></div>`).join("")}
      </div>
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
    <div class="card">
      <div class="card-title"><span>DPDP Data Portability Export</span></div>
      <p style="font-size:13px;color:var(--muted);margin:0 0 12px;">Download all children, baby logs, safe zones, pickups, and consent records as JSON.</p>
      <button class="btn btn-primary btn-sm" onclick="downloadDpdpExport()">Download Family Data (JSON)</button>
    </div>
  `;
}

async function renderBabyPortal() {
  const main = document.getElementById("main-content");
  const demo = getDemoState();
  const kids = demo.children;
  const baby = kids.find((c) => c.mode === "baby_infant") || kids[0];

  if (!baby) {
    main.innerHTML = `
      <div class="page-header"><div><h1 class="page-title">Baby &amp; Infant Nursery Hub (0-3 yrs)</h1><p class="page-sub">Local-edge LAN only. Add an infant profile with DPDP consent first.</p></div></div>
      <div class="card"><button class="btn btn-primary" onclick="switchPortal('parent');switchTab('children')">Add Infant Profile</button></div>
    `;
    return;
  }

  const logs = demo.baby_logs.filter((l) => l.child_id === baby.id);

  if (state.tab === "nursery") {
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Baby &amp; Infant Nursery Hub (${esc(baby.display_name)})</h1>
          <p class="page-sub">Local-edge Wi-Fi LAN processing only (zero cloud video/audio upload).</p>
        </div>
        <button class="btn btn-sm" onclick="doLogout()">Sign Out</button>
      </div>
      ${localBannerHtml()}
      <div class="card" style="border-color:#6366f1;background:#eef2ff;font-size:12.5px;padding:12px 16px;">
        <strong>CDSCO Non-Medical Notice:</strong> This nursery hub is a routine care and local-edge visual convenience tool only. It is not a medical device and makes zero SIDS, apnea, oxygen, or clinical diagnosis claims.
      </div>
      <div class="grid-2">
        <div class="nursery-frame">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="badge" style="background:rgba(255,255,255,0.16);color:#fff;">LOCAL_EDGE_ONLY (LAN)</span>
            <button class="btn btn-sm" style="background:rgba(255,255,255,0.16);color:#fff;border-color:rgba(255,255,255,0.3);" onclick="toggleNurseryShutter()">${state.nurseryShutterClosed ? "Open Privacy Shutter" : "Close Privacy Shutter"}</button>
          </div>
          <div style="text-align:center;padding:24px 10px;">
            <div style="font-size:15px;font-weight:800;">${state.nurseryShutterClosed ? "Privacy Shutter Closed" : "Local LAN Camera Slot Standby"}</div>
            <div style="font-size:12px;opacity:0.82;margin-top:4px;">${state.nurseryShutterClosed ? "Local video & microphone muted." : "Connect local RTSP/WebRTC nursery camera on home Wi-Fi. Raw frames never leave LAN."}</div>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:12px;opacity:0.9;">
            <span>Room Temp (Demo): 24.2 C</span>
            <span>Humidity (Demo): 52%</span>
          </div>
        </div>
        <div class="card" style="margin-bottom:0;">
          <div class="card-title"><span>Quick-Tap Care Logger</span><span class="badge badge-info">Non-Medical</span></div>
          <p style="font-size:13px;color:var(--muted);margin-top:0;">One tap records feeding, diaper, nap, or a visual posture check reminder.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
            <button class="btn btn-primary btn-sm" onclick="quickBabyLog('${esc(baby.id)}','feeding','Quick-logged feeding')">+ Feeding</button>
            <button class="btn btn-sm" onclick="quickBabyLog('${esc(baby.id)}','diaper','Quick-logged diaper change')">+ Diaper</button>
            <button class="btn btn-sm" onclick="quickBabyLog('${esc(baby.id)}','nap_start','Settled for nap')">+ Nap Start</button>
            <button class="btn btn-sm" onclick="quickBabyLog('${esc(baby.id)}','nap_end','Woke up from nap')">+ Nap End</button>
            <button class="btn btn-sm" onclick="quickBabyLog('${esc(baby.id)}','posture_check','Parent completed visual crib check')">+ Visual Check</button>
          </div>
          <div style="padding:10px 12px;border-radius:10px;background:var(--accent-soft);font-size:13px;">
            <strong>Routine Nudge:</strong> Last logged event was <strong>${logs[0] ? esc(logs[0].event_type) : "none"}</strong> (${logs[0] ? esc(logs[0].logged_at) : "-"}). Remember to keep the crib clear of loose pillows and blankets.
          </div>
        </div>
      </div>
    `;
    return;
  }

  if (state.tab === "timeline") {
    main.innerHTML = `
      <div class="page-header"><div><h1 class="page-title">Feeding, Diaper &amp; Nap Timeline (${esc(baby.display_name)})</h1></div></div>
      ${localBannerHtml()}
      <div class="card">
        <form class="form-grid" onsubmit="logBabyEvent(event, '${esc(baby.id)}')">
          <div><label>Event Type</label><select id="b-type"><option value="feeding">Feeding</option><option value="diaper">Diaper</option><option value="nap_start">Nap Start</option><option value="nap_end">Nap End</option><option value="cry_nudge">Cry Event Nudge (Test)</option></select></div>
          <div><label>Optional Note</label><input id="b-note" placeholder="e.g. 120 ml milk, calm sleep" /></div>
          <button class="btn btn-primary" type="submit">Save Routine Log</button>
        </form>
      </div>
      <div class="card">
        <table><thead><tr><th>Type</th><th>Note</th><th>Time</th></tr></thead><tbody>
        ${logs.map((l) => `<tr><td><span class="badge badge-info">${esc(l.event_type)}</span></td><td>${esc(l.note)}</td><td>${esc(l.logged_at)}</td></tr>`).join("") || '<tr><td colspan="3">No logs yet.</td></tr>'}
        </tbody></table>
      </div>
    `;
    return;
  }

  main.innerHTML = `
    <div class="page-header"><div><h1 class="page-title">Baby Profile &amp; DPDP Consent</h1></div></div>
    <div class="card">
      <strong>${esc(baby.display_name)}</strong> (${esc(baby.age_band)})
      <p style="font-size:13px;color:var(--muted);">DPDP Act 2023 Section 9 Verifiable Parental Consent: <span class="badge badge-ok">Verified</span></p>
      <button class="btn btn-sm" onclick="switchPortal('parent');switchTab('children')">Manage Children in Parent Portal</button>
    </div>
  `;
}

function toggleNurseryShutter() {
  state.nurseryShutterClosed = !state.nurseryShutterClosed;
  render();
}

function quickBabyLog(childId, type, note) {
  const demo = getDemoState();
  demo.baby_logs.unshift({ id: `bl_${Date.now().toString().slice(-5)}`, child_id: childId, event_type: type, note, logged_at: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
  saveDemoState(demo);
  render();
}

async function logBabyEvent(ev, childId) {
  ev.preventDefault();
  const type = document.getElementById("b-type").value;
  const note = document.getElementById("b-note").value.trim() || "Logged by parent";
  if (!isLocalMode()) {
    try {
      await apiFetch("/api/parent/baby/logs", { method: "POST", body: JSON.stringify({ child_id: childId, event_type: type, note }) });
      render();
      return;
    } catch { updateConnPill(false); }
  }
  quickBabyLog(childId, type, note);
}

async function actAlert(id, action, kind) {
  if (!isLocalMode()) {
    try {
      await apiFetch(`/api/parent/alerts/${id}/action`, { method: "POST", body: JSON.stringify({ action }) });
      render();
      return;
    } catch { updateConnPill(false); }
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
  const payload = {
    display_name: document.getElementById("ch-name").value.trim(),
    age_band: document.getElementById("ch-age").value,
    mode: document.getElementById("ch-mode").value,
    dpdp_verifiable_parental_consent: document.getElementById("ch-consent").checked,
  };
  if (!isLocalMode()) {
    try { await apiFetch("/api/parent/children", { method: "POST", body: JSON.stringify(payload) }); render(); return; } catch { updateConnPill(false); }
  }
  const demo = getDemoState();
  demo.children.push({
    id: `ch_${Date.now().toString().slice(-5)}`,
    display_name: payload.display_name,
    age_band: payload.age_band,
    mode: payload.mode,
    current_status_text: payload.mode === "baby_infant" ? "At Home Nursery (Local-Edge LAN)" : "Safe with Family",
    medical_allergy_notes: "None listed",
    dpdp_verifiable_parental_consent: payload.dpdp_verifiable_parental_consent,
    attendance: "at_home",
  });
  saveDemoState(demo);
  render();
}

function addSafeZone(ev) {
  ev.preventDefault();
  const demo = getDemoState();
  demo.safe_zones.push({
    id: `sz_${Date.now().toString().slice(-5)}`,
    label: document.getElementById("sz-label").value.trim(),
    lat: 28.56 + (Math.random() * 0.04 - 0.02),
    lon: 77.36 + (Math.random() * 0.04 - 0.02),
    radius_meters: Number(document.getElementById("sz-rad").value || 200),
  });
  saveDemoState(demo);
  render();
}

function addPickupPerson(ev) {
  ev.preventDefault();
  const demo = getDemoState();
  const pin = String(Math.floor(100000 + Math.random() * 900000));
  demo.pickups.push({
    id: `pk_${Date.now().toString().slice(-5)}`,
    person_name: document.getElementById("pk-name").value.trim(),
    relation: document.getElementById("pk-rel").value.trim(),
    verification_pin: pin,
  });
  saveDemoState(demo);
  render();
}

async function addEmergencyContact(ev) {
  ev.preventDefault();
  const payload = {
    priority: 1,
    name: document.getElementById("ec-name").value.trim(),
    relation: document.getElementById("ec-rel").value.trim(),
    phone: document.getElementById("ec-phone").value.trim(),
  };
  if (!isLocalMode()) {
    try { await apiFetch("/api/parent/contacts", { method: "POST", body: JSON.stringify(payload) }); render(); return; } catch { updateConnPill(false); }
  }
  const demo = getDemoState();
  demo.contacts.push({ priority: demo.contacts.length + 1, name: payload.name, relation: payload.relation, phone: payload.phone });
  saveDemoState(demo);
  render();
}

async function downloadDpdpExport() {
  let data = null;
  if (!isLocalMode()) {
    try { data = await apiFetch("/api/parent/export"); } catch { updateConnPill(false); }
  }
  if (!data) {
    data = {
      exported_at: new Date().toISOString(),
      standard: "DPDP Act 2023 Data Portability Export",
      family_id: state.user ? state.user.family_id : "fam_local",
      records: getDemoState(),
    };
  }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `dpdp-family-export-${(state.user && state.user.family_id) || "local"}.json`;
  a.click();
}

async function renderChild() {
  const main = document.getElementById("main-content");
  const demo = getDemoState();
  const kid = demo.children.find((c) => c.mode === "child_school") || demo.children[0];

  if (state.tab === "home") {
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Hi, ${esc(state.user.full_name || (kid && kid.display_name) || "Friend")}</h1>
          <p class="page-sub">Your safe space. Everything here is visible to you - no hidden tracking.</p>
        </div>
        <button class="btn btn-sm" onclick="doLogout()">Sign Out</button>
      </div>
      ${localBannerHtml()}
      <div class="card" style="background:var(--accent-soft);border-color:var(--accent);">
        <strong>Location Sharing is ON (Visible to You):</strong> Your safe-zone check-ins are shared only with your parents. You can always see when sharing is active.
      </div>
      <div class="card">
        <button class="sos-hero" onclick="sendChildSos()">ONE-TOUCH CHILD SOS</button>
        <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap;">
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

  if (state.tab === "report") {
    main.innerHTML = `
      <div class="page-header"><div><h1 class="page-title">Need Help? Private Safety Report</h1><p class="page-sub">Private from classmates and kept locked, except when a trusted adult or school Safeguarding Officer must step in to keep you safe (POCSO Sec. 19 protection).</p></div></div>
      ${localBannerHtml()}
      <div class="card">
        <form class="form-grid" onsubmit="submitChildReport(event)">
          <div><label>What happened?</label><select id="cr-cat"><option value="bullying">Bullying</option><option value="cyberbullying">Cyberbullying</option><option value="unsafe_link">Unsafe Link / Message</option><option value="other">Something made me uncomfortable</option></select></div>
          <div><label>Tell a trusted adult in your own words</label><textarea id="cr-desc" rows="3" required placeholder="You are safe to share here"></textarea></div>
          <button class="btn btn-primary" type="submit">Send Privately to Trusted Adults</button>
        </form>
        <div id="cr-out" style="margin-top:10px;font-size:13.5px;"></div>
      </div>
    `;
    return;
  }

  if (state.tab === "mood") {
    const moods = [
      { id: "happy", label: "Happy" },
      { id: "calm", label: "Calm" },
      { id: "tired", label: "Tired" },
      { id: "worried", label: "Worried" },
      { id: "sad", label: "Sad" },
      { id: "talk_to_adult", label: "Want to Talk to an Adult" },
    ];
    main.innerHTML = `
      <div class="page-header"><div><h1 class="page-title">Voluntary Mood Check-In</h1><p class="page-sub">No clinical labels or face scanning. Share only if you want your parents to know how your day feels.</p></div></div>
      ${localBannerHtml()}
      <div class="card">
        <div class="mood-grid">
          ${moods.map((m) => `<button class="mood-btn" onclick="sendMood('${m.id}')">${esc(m.label)}</button>`).join("")}
        </div>
        <div id="md-out" style="margin-top:12px;font-size:13.5px;color:var(--primary);font-weight:700;"></div>
      </div>
    `;
    return;
  }

  const completed = demo.quests.filter((q) => q.done).length;
  main.innerHTML = `
    <div class="page-header"><div><h1 class="page-title">Digital Safety Quests (${completed}/${demo.quests.length} Completed)</h1><p class="page-sub">Check off each safety skill once you have practiced it with your family.</p></div></div>
    ${localBannerHtml()}
    ${demo.quests.map((x) => `
      <div class="card" style="display:flex;align-items:flex-start;gap:12px;">
        <input type="checkbox" ${x.done ? "checked" : ""} onchange="toggleQuest('${esc(x.id)}')" style="width:20px;height:20px;margin-top:2px;cursor:pointer;" />
        <div>
          <strong>${esc(x.title)}</strong>
          <p style="margin:5px 0 0;color:var(--muted);font-size:13.5px;">${esc(x.tip)}</p>
        </div>
      </div>
    `).join("")}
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
      out.innerHTML = `<span class="badge badge-red">SOS Sent</span> Your parents and school safeguarding officer have been notified. Childline: <strong>${esc(res.helpline)}</strong>.`;
      return;
    } catch { updateConnPill(false); }
  }
  const demo = getDemoState();
  demo.sos_alerts.unshift({ id: `sos_${Date.now().toString().slice(-5)}`, title: `${state.user.full_name || "Child"} pressed One-Touch Child SOS`, status: "open" });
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
  if (!isLocalMode()) {
    try { await apiFetch("/api/child/wellbeing", { method: "POST", body: JSON.stringify({ mood_tag: tag }) }); } catch { updateConnPill(false); }
  }
  const demo = getDemoState();
  demo.moods.unshift({ id: `md_${Date.now().toString().slice(-5)}`, mood_tag: tag, note: "Shared voluntarily from Child Safe Space", created_at: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
  saveDemoState(demo);
  out.textContent = `Saved your check-in: ${tag.replace(/_/g, " ")}.`;
}

async function renderSchool() {
  const main = document.getElementById("main-content");
  const demo = getDemoState();
  const students = demo.children.filter((c) => c.mode !== "baby_infant");

  if (state.tab === "overview") {
    const checkedIn = students.filter((s) => s.attendance === "checked_in").length;
    const mismatches = demo.pickup_events.filter((e) => e.result !== "APPROVED").length;
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">School Safety Overview (${esc(state.user.school_id || "sch_lotus_01")})</h1>
          <p class="page-sub">Signed in as ${esc(state.user.full_name)} (${esc(state.user.role)})</p>
        </div>
        <button class="btn btn-sm" onclick="doLogout()">Sign Out</button>
      </div>
      ${localBannerHtml()}
      <div class="grid">
        <div class="card" style="margin:0;"><div style="font-size:12px;color:var(--muted);font-weight:700;">ENROLLED STUDENTS</div><div style="font-size:28px;font-weight:900;margin-top:4px;">${students.length}</div></div>
        <div class="card" style="margin:0;"><div style="font-size:12px;color:var(--muted);font-weight:700;">CHECKED IN TODAY</div><div style="font-size:28px;font-weight:900;margin-top:4px;color:var(--ok);">${checkedIn}</div></div>
        <div class="card" style="margin:0;"><div style="font-size:12px;color:var(--muted);font-weight:700;">REGISTERED BUSES</div><div style="font-size:28px;font-weight:900;margin-top:4px;">${demo.buses.length}</div></div>
        <div class="card" style="margin:0;"><div style="font-size:12px;color:var(--muted);font-weight:700;">GATE PIN MISMATCHES</div><div style="font-size:28px;font-weight:900;margin-top:4px;color:var(--danger);">${mismatches}</div></div>
      </div>
    `;
    return;
  }

  if (state.tab === "students") {
    main.innerHTML = `
      <div class="page-header"><div><h1 class="page-title">Authorized Student Roster &amp; Attendance</h1></div></div>
      ${localBannerHtml()}
      <div class="card">
        <table><thead><tr><th>Student</th><th>Status</th><th>Medical / Allergy Notes</th><th>Attendance Action</th></tr></thead><tbody>
        ${students.map((s) => `
          <tr>
            <td><strong>${esc(s.display_name)}</strong><div><code>${esc(s.id)}</code></div></td>
            <td><span class="badge ${s.attendance === "checked_in" ? "badge-ok" : "badge-info"}">${esc(s.attendance || "at_home")}</span></td>
            <td>${esc(s.medical_allergy_notes || "None")}</td>
            <td><button class="btn btn-sm" onclick="toggleStudentAttendance('${esc(s.id)}')">${s.attendance === "checked_in" ? "Mark Checked Out" : "Mark Checked In"}</button></td>
          </tr>
        `).join("")}
        </tbody></table>
      </div>
    `;
    return;
  }

  if (state.tab === "gate") {
    main.innerHTML = `
      <div class="page-header"><div><h1 class="page-title">Gate Pickup PIN Verification</h1><p class="page-sub">Validates guardian 6-digit PINs against Parent Portal authorizations. Any mismatch blocks handover and alerts the parent.</p></div></div>
      ${localBannerHtml()}
      <div class="card">
        <form class="form-grid" onsubmit="verifyGatePin(event)">
          <div>
            <label>Select Student</label>
            <select id="g-child">${students.map((s) => `<option value="${esc(s.id)}">${esc(s.display_name)} (${esc(s.id)})</option>`).join("")}</select>
          </div>
          <div><label>6-Digit Guardian PIN (Demo authorized PINs: 482910 or 739104)</label><input id="g-pin" placeholder="Enter 6-digit PIN" maxlength="6" required /></div>
          <button class="btn btn-primary" type="submit">Verify Handover</button>
        </form>
        <div id="g-out" style="margin-top:12px;font-size:13.5px;"></div>
      </div>
    `;
    return;
  }

  if (state.tab === "transport") {
    main.innerHTML = `<div class="page-header"><div><h1 class="page-title">School Bus Fleet (AIS-140)</h1></div></div>${localBannerHtml()}<div class="card"><table><thead><tr><th>Route</th><th>Vehicle Reg</th><th>GPS Adapter</th></tr></thead><tbody>${demo.buses.map((b) => `<tr><td><strong>${esc(b.route_name)}</strong></td><td><code>${esc(b.vehicle_reg)}</code></td><td><span class="badge badge-amber">${esc(b.gps_adapter_status)}</span></td></tr>`).join("")}</tbody></table></div>`;
    return;
  }

  if (state.tab === "safeguarding") {
    main.innerHTML = `<div class="page-header"><div><h1 class="page-title">School Safeguarding Case Queue</h1><p class="page-sub">Confidential access restricted to designated Safeguarding Officer.</p></div></div>${localBannerHtml()}<div class="card">${demo.safeguarding.map((c) => `<div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;"><div><strong>${esc(c.category)}</strong>: ${esc(c.description)} <span class="badge badge-amber">${esc(c.status)}</span></div>${c.status !== "resolved" ? `<button class="btn btn-sm" onclick="resolveSafeguarding('${esc(c.id)}')">Mark Resolved</button>` : ""}</div>`).join("") || "<p>No open cases.</p>"}</div>`;
    return;
  }

  main.innerHTML = `<div class="page-header"><div><h1 class="page-title">Immutable School Audit Trail</h1></div></div>${localBannerHtml()}<div class="card"><table><thead><tr><th>Action</th><th>Detail</th><th>Entry Hash</th></tr></thead><tbody>${demo.audit_logs.map((a) => `<tr><td><code>${esc(a.action)}</code></td><td>${esc(a.detail || "-")}</td><td><code>${esc(String(a.entry_hash || "").slice(0, 16))}...</code></td></tr>`).join("")}</tbody></table></div>`;
}

async function toggleStudentAttendance(id) {
  const demo = getDemoState();
  const s = demo.children.find((c) => c.id === id);
  if (s) {
    s.attendance = s.attendance === "checked_in" ? "checked_out" : "checked_in";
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
        ? `<span class="badge badge-ok">Approved</span> Verified pickup person: <strong>${esc(res.matched_person)}</strong>`
        : `<span class="badge badge-red">Blocked</span> Mismatch logged and parent alerted!`;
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
    out.innerHTML = `<span class="badge badge-ok">Approved</span> Verified authorized guardian: <strong>${esc(match.person_name)}</strong> (${esc(match.relation)}).`;
  } else {
    demo.pickup_events.unshift({ id: `pe_${Date.now().toString().slice(-5)}`, result: "MISMATCH_BLOCKED", matched_person: null, child_id: childId, created_at: ts });
    demo.ai_alerts.unshift({ id: `ai_${Date.now().toString().slice(-5)}`, title: "School Gate Pickup PIN Mismatch Blocked", detail: `Invalid PIN entered at school gate for ${childId} at ${ts}. Handover blocked.`, status: "open" });
    demo.audit_logs.unshift({ action: "GATE_PICKUP_MISMATCH_BLOCKED", detail: `Blocked invalid PIN for ${childId}`, entry_hash: await computeSha256Hex(`blk:${childId}:${ts}`) });
    saveDemoState(demo);
    out.innerHTML = `<span class="badge badge-red">Blocked</span> Invalid PIN! Handover blocked, audit logged, and parent alerted.`;
  }
}

async function render() {
  destroyMap();
  renderNav();
  const main = document.getElementById("main-content");
  if (needsAuth()) {
    const isSignup = state.authMode === "signup";
    const pending = state.pendingSignup;
    const prePhone = pending ? pending.phone : "";
    const prePin = pending ? pending.pin : "";
    const portalLabel = state.portal === "baby" ? "Baby & Infant Hub (Parent Sign In)" : `${state.portal} portal`;
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">${pending ? "Complete Quick Sign-Up" : isSignup ? "Create Account & Set 4-Digit PIN" : "Sign In"} (${esc(portalLabel)})</h1>
          <p class="page-sub">Simple 10-digit Indian mobile number + user-set 4-digit PIN.</p>
        </div>
      </div>
      <div class="card">
        <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm ${!isSignup ? "btn-primary" : ""}" onclick="setAuthMode('login')">Sign In</button>
          <button type="button" class="btn btn-sm ${isSignup ? "btn-primary" : ""}" onclick="setAuthMode('signup')">New User? Set 4-Digit PIN</button>
        </div>
        ${pending ? `<div style="background:var(--accent-soft);border:1px solid var(--accent);padding:10px 12px;border-radius:10px;font-size:13px;margin-bottom:12px;">No account found for <strong>+91 ${esc(prePhone)}</strong>. We kept your mobile number and 4-digit PIN ready - just enter your name below to sign up and sign in right away.</div>` : ""}
        <form class="form-grid" onsubmit="doPhoneAuth(event)">
          <div>
            <label>Mobile Number (10 digits)</label>
            <input id="l-phone" type="tel" inputmode="numeric" maxlength="14" value="${esc(prePhone)}" placeholder="9876543210" ${pending ? "readonly" : ""} required />
          </div>
          <div>
            <label>4-Digit PIN</label>
            <input id="l-pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" value="${esc(prePin)}" placeholder="4 digits (e.g. 1234)" ${pending ? "readonly" : ""} required />
          </div>
          ${isSignup ? `<div><label>Full Name</label><input id="l-name" type="text" placeholder="Enter your full name" autofocus required /></div>` : ""}
          ${isSignup && !pending ? `
          <div>
            <label>Confirm 4-Digit PIN</label>
            <input id="l-pin2" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" placeholder="Re-enter 4-digit PIN" required />
          </div>` : ""}
          <button class="btn btn-primary" type="submit">${pending ? "Complete Quick Sign-Up & Sign In" : isSignup ? "Create Account & Set PIN" : "Sign In with Mobile + PIN"}</button>
          ${pending ? `<button type="button" class="btn btn-sm" onclick="setAuthMode('login')">Use a Different Number</button>` : ""}
          <div id="l-err" style="color:var(--danger);font-size:13px;"></div>
        </form>
        <p style="font-size:12px;color:var(--muted);margin-top:10px;">If your number is new, we automatically carry your details into quick sign-up.</p>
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

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
checkApiHealth().finally(() => render());
