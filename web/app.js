/* Look After Your Kids - Desktop Web & Mobile PWA Client */

const API_BASE = window.LAYK_API_BASE || (window.location.hostname.includes("pages.dev") || window.location.hostname === "look-after-your-kids.anchit-tandon.com"
  ? "https://api-look-after-your-kids.anchit-tandon.com"
  : "");

const state = {
  portal: "parent",
  tab: "overview",
  token: localStorage.getItem("layk_token") || "",
  user: JSON.parse(localStorage.getItem("layk_user") || "null"),
};

const TABS = {
  parent: [
    { id: "overview", label: "Family Overview" },
    { id: "baby", label: "Baby / Infant Hub" },
    { id: "children", label: "Children & DPDP" },
    { id: "zones", label: "Safe Zones" },
    { id: "transport", label: "School Transport" },
    { id: "pickups", label: "Authorized Pickups" },
    { id: "alerts", label: "SOS vs AI Alerts" },
    { id: "safeguarding", label: "Safeguarding" },
    { id: "wellbeing", label: "Wellbeing" },
    { id: "contacts", label: "Contacts & Export" },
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

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

async function apiFetch(path, opts = {}) {
  const headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
  if (state.token) headers["Authorization"] = `Bearer ${state.token}`;
  const res = await fetch(`${API_BASE}${path}`, Object.assign({}, opts, { headers }));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(data.detail || `Request failed (${res.status})`); err.status = res.status; throw err; }
  return data;
}

function switchPortal(p) {
  state.portal = p;
  state.tab = TABS[p][0].id;
  ["parent", "child", "school"].forEach((k) => {
    document.getElementById(`btn-${k}`).classList.toggle("active", k === p);
  });
  render();
}

function switchTab(id) { state.tab = id; render(); }

function renderNav() {
  const list = TABS[state.portal];
  document.getElementById("sidebar").innerHTML = list.map((t) => `<button class="nav-item ${state.tab === t.id ? "active" : ""}" onclick="switchTab('${t.id}')">${esc(t.label)}</button>`).join("");
  document.getElementById("mobile-nav").innerHTML = list.slice(0, 5).map((t) => `<button class="${state.tab === t.id ? "active" : ""}" onclick="switchTab('${t.id}')">${esc(t.label.split(" ")[0])}</button>`).join("");
}

state.authMode = "login";
state.pendingSignup = null;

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

async function hashLocalPin(phone, pin) {
  if (window.crypto && window.crypto.subtle) {
    const buf = new TextEncoder().encode(`layk_pin_v1:${phone}:${pin}`);
    const digest = await window.crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `pin_${phone}_${pin}`;
}

function getLocalPinStore() {
  try { return JSON.parse(localStorage.getItem("layk_local_pin_users") || "{}"); } catch { return {}; }
}

function saveLocalPinStore(store) {
  localStorage.setItem("layk_local_pin_users", JSON.stringify(store));
}

function needsAuth() {
  if (!state.token || !state.user) return true;
  if (state.portal === "parent" && state.user.role !== "parent") return true;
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
        school_id: role === "school_admin" ? "sch_demo_01" : null,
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

async function renderParent() {
  const main = document.getElementById("main-content");
  if (state.tab === "overview") {
    const ov = await apiFetch("/api/parent/overview");
    main.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <div><h1 class="page-title">Family Safety Overview</h1><p class="page-sub">Row-level isolated to your family account (${esc(state.user.family_id)})</p></div>
        <button class="btn btn-sm" onclick="doLogout()">Sign Out</button>
      </div>
      <div class="grid">
        ${ov.children.map((c) => `
          <div class="card" style="margin:0;">
            <span class="badge ${c.mode === 'baby_infant' ? 'badge-info' : 'badge-ok'}">${esc(c.mode)}</span>
            <h3 style="margin:8px 0 4px;">${esc(c.display_name)}</h3>
            <p style="margin:0;color:#475569;font-size:13px;">${esc(c.current_status_text)}</p>
          </div>
        `).join("")}
      </div>
      <div class="card"><strong>Active Alerts:</strong> <span class="badge badge-red">Child SOS: ${ov.sos_count}</span> <span class="badge badge-amber">AI / Sensor Risk: ${ov.ai_risk_count}</span></div>
    `;
    return;
  }

  if (state.tab === "baby") {
    const kidsRes = await apiFetch("/api/parent/children");
    const kids = kidsRes.children || [];
    const baby = kids.find((c) => c.mode === "baby_infant") || kids[0];
    if (!baby) {
      main.innerHTML = `
        <h1 class="page-title">Baby &amp; Infant Nursery Hub (0-3 yrs)</h1>
        <p class="page-sub">Local-edge Wi-Fi only (raw video/audio never uploaded). Non-medical routine guidance only.</p>
        <div class="card">
          <strong>Add your first baby / infant profile to begin</strong>
          <p style="font-size:13px;color:#475569;margin:6px 0 12px;">Verifiable parental consent (DPDP Act 2023 Section 9) is required before storing any child profile.</p>
          <button class="btn btn-primary" onclick="switchTab('children')">Add Child with DPDP Consent</button>
        </div>
      `;
      return;
    }
    const data = await apiFetch(`/api/parent/baby/${encodeURIComponent(baby.id)}`);
    main.innerHTML = `
      <h1 class="page-title">Baby &amp; Infant Nursery Hub (${esc(baby.display_name)})</h1>
      <p class="page-sub">${esc(data.nursery_edge_status)} - ${esc(data.disclaimer)}</p>
      <div class="card"><strong>Routine Guidance:</strong><p style="margin:6px 0 0;">${esc(data.routine_nudge)}</p></div>
      <div class="card">
        <strong>Log Feeding / Diaper / Nap Event</strong>
        <form class="form-grid" onsubmit="logBabyEvent(event, '${esc(baby.id)}')" style="margin-top:8px;">
          <select id="b-type"><option value="feeding">Feeding</option><option value="diaper">Diaper</option><option value="nap_start">Nap Start</option><option value="nap_end">Nap End</option><option value="cry_alert">Cry Alert (Test)</option></select>
          <input id="b-note" placeholder="Optional note" />
          <button class="btn btn-primary" type="submit">Save Routine Log</button>
        </form>
      </div>
      <div class="card"><strong>Recent Logs</strong><table><thead><tr><th>Type</th><th>Note</th><th>Time</th></tr></thead><tbody>${data.routine_logs.map((l) => `<tr><td>${esc(l.event_type)}</td><td>${esc(l.note)}</td><td>${esc(l.logged_at)}</td></tr>`).join("") || '<tr><td colspan="3">No logs yet.</td></tr>'}</tbody></table></div>
    `;
    return;
  }

  if (state.tab === "alerts") {
    const data = await apiFetch("/api/parent/alerts");
    main.innerHTML = `
      <h1 class="page-title">Child SOS vs AI / Sensor Risk Alerts</h1>
      <div class="card"><strong style="color:#dc2626;">Priority 1: Child-Initiated SOS</strong>${data.child_sos_alerts.map((a) => `<p>${esc(a.title)} - ${esc(a.status)} <button class="btn btn-sm" onclick="actAlert('${esc(a.id)}','resolve')">Resolve</button></p>`).join("") || "<p>No active Child SOS alerts.</p>"}</div>
      <div class="card"><strong style="color:#d97706;">Priority 2: AI / Sensor Risk Alerts (Parent Check Required)</strong>${data.ai_sensor_risk_alerts.map((a) => `<p>${esc(a.title)}: ${esc(a.detail)} (${esc(a.status)}) <button class="btn btn-sm" onclick="actAlert('${esc(a.id)}','acknowledge')">Acknowledge</button> <button class="btn btn-sm" onclick="actAlert('${esc(a.id)}','resolve')">Resolve</button></p>`).join("") || "<p>No AI/sensor risk alerts.</p>"}</div>
    `;
    return;
  }

  if (state.tab === "pickups") {
    const data = await apiFetch("/api/parent/pickups");
    main.innerHTML = `
      <h1 class="page-title">Authorized Pickup Persons &amp; Verification PINs</h1>
      <div class="card"><table><thead><tr><th>Name</th><th>Relation</th><th>Verification PIN</th></tr></thead><tbody>${data.authorized_pickups.map((p) => `<tr><td>${esc(p.person_name)}</td><td>${esc(p.relation)}</td><td><code>${esc(p.verification_pin)}</code></td></tr>`).join("")}</tbody></table></div>
      <div class="card"><strong>Recent Gate Events</strong>${data.pickup_events.map((e) => `<div>${esc(e.result)} - ${esc(e.matched_person || 'BLOCKED')} (${esc(e.created_at)})</div>`).join("") || "<p>No gate events yet.</p>"}</div>
    `;
    return;
  }

  if (state.tab === "zones") {
    const data = await apiFetch("/api/parent/safe-zones");
    main.innerHTML = `<h1 class="page-title">Transparent Safe Zones</h1><p class="page-sub">Children see a visible sharing notice. Zero covert tracking.</p><div class="card">${data.safe_zones.map((z) => `<div><strong>${esc(z.label)}</strong> - radius ${esc(z.radius_meters)}m</div>`).join("")}</div>`;
    return;
  }

  if (state.tab === "transport") {
    const data = await apiFetch("/api/parent/transport");
    main.innerHTML = `<h1 class="page-title">School &amp; Transport Tracker</h1><p class="page-sub">External GPS adapter: <strong>${esc(data.gps_adapter_status)}</strong></p><div class="card">${data.buses.map((b) => `<div><strong>${esc(b.route_name)}</strong> (${esc(b.vehicle_reg)}) - ${esc(b.gps_adapter_status)}</div>`).join("")}</div>`;
    return;
  }

  if (state.tab === "safeguarding") {
    const data = await apiFetch("/api/parent/safeguarding");
    main.innerHTML = `<h1 class="page-title">Confidential Safeguarding Cases</h1><p class="page-sub">Visible only to parents and the school's designated Safeguarding Officer.</p><div class="card">${data.cases.map((c) => `<div><strong>${esc(c.category)}</strong>: ${esc(c.description)} (${esc(c.status)})</div>`).join("") || "<p>No open safeguarding cases.</p>"}</div>`;
    return;
  }

  if (state.tab === "wellbeing") {
    const data = await apiFetch("/api/parent/wellbeing");
    main.innerHTML = `<h1 class="page-title">Voluntary Mood Check-In History</h1><p class="page-sub">${esc(data.note)}</p><div class="card">${data.checkins.map((m) => `<div><strong>${esc(m.mood_tag)}</strong> - ${esc(m.note)}</div>`).join("") || "<p>No check-ins recorded yet.</p>"}</div>`;
    return;
  }

  if (state.tab === "children") {
    const data = await apiFetch("/api/parent/children");
    main.innerHTML = `
      <h1 class="page-title">Children &amp; DPDP Act Consent Manager</h1>
      <div class="card">${data.children.length ? data.children.map((c) => `<div><strong>${esc(c.display_name)}</strong> (${esc(c.age_band)}, ${esc(c.mode)}) - DPDP Consent: <span class="badge badge-ok">${c.dpdp_verifiable_parental_consent ? 'Verified' : 'Missing'}</span></div>`).join("") : "<p>No children added yet.</p>"}</div>
      <div class="card">
        <strong>Add Child / Baby Profile</strong>
        <form class="form-grid" onsubmit="addChildProfile(event)" style="margin-top:8px;">
          <input id="ch-name" placeholder="Child Display Name" required />
          <select id="ch-age"><option value="infant_0_3">Infant (0-3 yrs)</option><option value="under_8">Under 8</option><option value="8_to_12">8 to 12</option><option value="13_to_17">13 to 17</option></select>
          <select id="ch-mode"><option value="baby_infant">Baby / Infant Nursery Mode</option><option value="child_school">Child &amp; School Safety Mode</option></select>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;"><input id="ch-consent" type="checkbox" required /> I grant verifiable parental consent under DPDP Act 2023 Section 9.</label>
          <button class="btn btn-primary" type="submit">Add Child Profile</button>
        </form>
      </div>
    `;
    return;
  }

  const contacts = await apiFetch("/api/parent/contacts");
  main.innerHTML = `
    <h1 class="page-title">Emergency Contacts &amp; DPDP Export</h1>
    <div class="card">${contacts.contacts.length ? contacts.contacts.map((c) => `<div>#${esc(c.priority)} <strong>${esc(c.name)}</strong> (${esc(c.relation)}): ${esc(c.phone)}</div>`).join("") : "<p>No emergency contacts yet.</p>"}</div>
    <div class="card">
      <strong>Add Emergency Contact</strong>
      <form class="form-grid" onsubmit="addEmergencyContact(event)" style="margin-top:8px;">
        <input id="ec-name" placeholder="Contact Name" required />
        <input id="ec-rel" placeholder="Relation (e.g. Mother, Father, Guardian)" required />
        <input id="ec-phone" placeholder="10-digit Mobile Number" required />
        <button class="btn btn-primary" type="submit">Save Contact</button>
      </form>
    </div>
    <div class="card">
      <strong>DPDP Data Portability</strong>
      <p style="font-size:13px;color:#475569;margin:6px 0 10px;">Download all family records stored in your isolated tenant as JSON.</p>
      <button class="btn btn-sm" onclick="downloadDpdpExport()">Download Family Data (JSON)</button>
    </div>
  `;
}

async function logBabyEvent(ev, childId) {
  ev.preventDefault();
  await apiFetch("/api/parent/baby/logs", {
    method: "POST",
    body: JSON.stringify({
      child_id: childId,
      event_type: document.getElementById("b-type").value,
      note: document.getElementById("b-note").value,
    }),
  });
  render();
}

async function actAlert(id, action) {
  await apiFetch(`/api/parent/alerts/${id}/action`, { method: "POST", body: JSON.stringify({ action }) });
  render();
}

async function addChildProfile(ev) {
  ev.preventDefault();
  await apiFetch("/api/parent/children", {
    method: "POST",
    body: JSON.stringify({
      display_name: document.getElementById("ch-name").value.trim(),
      age_band: document.getElementById("ch-age").value,
      mode: document.getElementById("ch-mode").value,
      dpdp_verifiable_parental_consent: document.getElementById("ch-consent").checked,
    }),
  });
  render();
}

async function addEmergencyContact(ev) {
  ev.preventDefault();
  await apiFetch("/api/parent/contacts", {
    method: "POST",
    body: JSON.stringify({
      priority: 1,
      name: document.getElementById("ec-name").value.trim(),
      relation: document.getElementById("ec-rel").value.trim(),
      phone: document.getElementById("ec-phone").value.trim(),
    }),
  });
  render();
}

async function downloadDpdpExport() {
  const data = await apiFetch("/api/parent/export");
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `dpdp-family-export-${state.user.family_id || "data"}.json`;
  a.click();
}

async function renderChild() {
  const main = document.getElementById("main-content");
  if (state.tab === "home") {
    const data = await apiFetch("/api/child/home");
    main.innerHTML = `
      <div style="display:flex;justify-content:space-between;"><h1 class="page-title">Hi, ${esc(data.child.display_name)}</h1><button class="btn btn-sm" onclick="doLogout()">Sign Out</button></div>
      <div class="card"><strong>Location Transparency:</strong> ${esc(data.transparent_sharing_notice)}</div>
      <div class="card"><button class="sos-hero" onclick="sendChildSos()">ONE-TOUCH CHILD SOS</button><div id="c-sos-out" style="margin-top:10px;"></div></div>
      <div class="card"><strong>Trusted Contacts</strong>${data.trusted_contacts.map((c) => `<div>${esc(c.name)} (${esc(c.relation)}): <strong>${esc(c.phone)}</strong></div>`).join("")}</div>
    `;
    return;
  }
  if (state.tab === "report") {
    main.innerHTML = `<h1 class="page-title">Need Help? Private Safety Report</h1><p class="page-sub">Private from classmates and kept locked, except when a trusted adult or safeguarding officer must step in to keep you safe.</p><div class="card"><form class="form-grid" onsubmit="submitChildReport(event)"><select id="cr-cat"><option value="bullying">Bullying</option><option value="cyberbullying">Cyberbullying</option><option value="unsafe_link">Unsafe Link</option><option value="other">Something uncomfortable</option></select><textarea id="cr-desc" rows="3" required placeholder="Tell a trusted adult what happened"></textarea><button class="btn btn-primary" type="submit">Send Privately</button></form><div id="cr-out" style="margin-top:8px;"></div></div>`;
    return;
  }
  if (state.tab === "mood") {
    main.innerHTML = `<h1 class="page-title">Voluntary Mood Check-In</h1><p class="page-sub">No clinical labels or face scanning. Share only if you want to.</p><div class="card" style="display:flex;gap:8px;flex-wrap:wrap;">${["happy","calm","tired","worried","sad","talk_to_adult"].map((m) => `<button class="btn" onclick="sendMood('${m}')">${esc(m.replace(/_/g," "))}</button>`).join("")}<div id="md-out" style="width:100%;margin-top:8px;"></div></div>`;
    return;
  }
  const q = await apiFetch("/api/child/digital-safety");
  main.innerHTML = `<h1 class="page-title">Digital Safety Quests</h1>${q.quests.map((x) => `<div class="card"><strong>${esc(x.title)}</strong><p style="margin:6px 0 0;">${esc(x.tip)}</p></div>`).join("")}`;
}

async function sendChildSos() {
  const res = await apiFetch("/api/child/sos", { method: "POST", body: JSON.stringify({ note: "Child pressed One-Touch SOS" }) });
  document.getElementById("c-sos-out").innerHTML = `<span class="badge badge-red">SOS Sent</span> Your parents and school safeguarding officer have been notified. Childline: <strong>${esc(res.helpline)}</strong>.`;
}
async function submitChildReport(ev) {
  ev.preventDefault();
  const res = await apiFetch("/api/child/report", { method: "POST", body: JSON.stringify({ category: document.getElementById("cr-cat").value, description: document.getElementById("cr-desc").value }) });
  document.getElementById("cr-out").textContent = `Report sent (${res.id}). Shared with: ${res.shared_with}.`;
}
async function sendMood(tag) {
  await apiFetch("/api/child/wellbeing", { method: "POST", body: JSON.stringify({ mood_tag: tag }) });
  document.getElementById("md-out").textContent = `Saved check-in: ${tag}`;
}

async function renderSchool() {
  const main = document.getElementById("main-content");
  if (state.tab === "overview") {
    const ov = await apiFetch("/api/school/overview");
    main.innerHTML = `<div style="display:flex;justify-content:space-between;"><h1 class="page-title">School Safety Overview (${esc(ov.school_id)})</h1><button class="btn btn-sm" onclick="doLogout()">Sign Out</button></div><div class="grid"><div class="card" style="margin:0;">Students: <strong>${ov.enrolled_students}</strong></div><div class="card" style="margin:0;">Buses: <strong>${ov.buses_registered}</strong></div><div class="card" style="margin:0;">Pickup Mismatches: <strong>${ov.pickup_mismatches}</strong></div></div>`;
    return;
  }
  if (state.tab === "students") {
    const data = await apiFetch("/api/school/students");
    main.innerHTML = `<h1 class="page-title">Authorized Student Roster</h1><div class="card">${data.students.map((s) => `<div><strong>${esc(s.display_name)}</strong> - ${esc(s.current_status_text)} (${esc(s.medical_allergy_notes)})</div>`).join("")}</div>`;
    return;
  }
  if (state.tab === "gate") {
    main.innerHTML = `<h1 class="page-title">Gate Pickup PIN Verification</h1><div class="card"><form class="form-grid" onsubmit="verifyGatePin(event)"><input id="g-child" value="ch_kid_01" required /><input id="g-pin" placeholder="Enter 6-digit Guardian PIN (demo: 482910)" required /><button class="btn btn-primary" type="submit">Verify Handover</button></form><div id="g-out" style="margin-top:10px;"></div></div>`;
    return;
  }
  if (state.tab === "transport") {
    const data = await apiFetch("/api/school/transport");
    main.innerHTML = `<h1 class="page-title">School Bus Fleet</h1><div class="card">${data.buses.map((b) => `<div><strong>${esc(b.route_name)}</strong> (${esc(b.vehicle_reg)}) - ${esc(b.gps_adapter_status)}</div>`).join("")}</div>`;
    return;
  }
  if (state.tab === "safeguarding") {
    const data = await apiFetch("/api/school/safeguarding");
    main.innerHTML = `<h1 class="page-title">Safeguarding Case Queue</h1><div class="card">${data.cases.map((c) => `<div><strong>${esc(c.category)}</strong>: ${esc(c.description)}</div>`).join("") || "<p>No open cases.</p>"}</div>`;
    return;
  }
  const aud = await apiFetch("/api/school/audit");
  main.innerHTML = `<h1 class="page-title">School Audit Trail</h1><div class="card">${aud.audit_logs.map((a) => `<div>${esc(a.action)} - <code>${esc(a.entry_hash.slice(0,14))}...</code></div>`).join("") || "<p>No audit logs yet.</p>"}</div>`;
}

async function verifyGatePin(ev) {
  ev.preventDefault();
  const res = await apiFetch("/api/school/pickup-gate/verify", {
    method: "POST",
    body: JSON.stringify({ child_id: document.getElementById("g-child").value, entered_pin: document.getElementById("g-pin").value }),
  });
  document.getElementById("g-out").innerHTML = res.approved
    ? `<span class="badge badge-ok">Approved</span> Verified pickup person: <strong>${esc(res.matched_person)}</strong>`
    : `<span class="badge badge-red">Blocked</span> Mismatch logged and parent alerted!`;
}

async function render() {
  renderNav();
  const main = document.getElementById("main-content");
  if (needsAuth()) {
    const isSignup = state.authMode === "signup";
    const pending = state.pendingSignup;
    const prePhone = pending ? pending.phone : "";
    const prePin = pending ? pending.pin : "";
    main.innerHTML = `
      <h1 class="page-title">${pending ? "Complete Quick Sign-Up" : isSignup ? "Create Account & Set 4-Digit PIN" : "Sign In"} (${esc(state.portal)} portal)</h1>
      <div class="card">
        <div style="display:flex;gap:8px;margin-bottom:14px;">
          <button type="button" class="btn btn-sm ${!isSignup ? "btn-primary" : ""}" onclick="setAuthMode('login')">Sign In</button>
          <button type="button" class="btn btn-sm ${isSignup ? "btn-primary" : ""}" onclick="setAuthMode('signup')">New User? Set 4-Digit PIN</button>
        </div>
        ${pending ? `<div style="background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af;padding:10px 12px;border-radius:8px;font-size:13px;margin-bottom:12px;">No account found for <strong>+91 ${esc(prePhone)}</strong>. We kept your mobile number and 4-digit PIN ready - just enter your name below to sign up and sign in right away.</div>` : ""}
        <form class="form-grid" onsubmit="doPhoneAuth(event)">
          <div>
            <label>Mobile Number (10 digits)</label>
            <input id="l-phone" type="tel" inputmode="numeric" maxlength="14" value="${esc(prePhone)}" placeholder="9876543210" ${pending ? "readonly" : ""} required />
          </div>
          <div>
            <label>${isSignup ? "4-Digit PIN" : "4-Digit PIN"}</label>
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
          <div id="l-err" style="color:#dc2626;font-size:13px;"></div>
        </form>
        <p style="font-size:12px;color:#64748b;margin-top:10px;">Simple mobile number + user-set 4-digit PIN. If your number is new, we automatically carry your details into quick sign-up.</p>
      </div>
    `;
    return;
  }

  if (state.user && state.user.local_only) {
    main.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
        <div>
          <h1 class="page-title">${esc(state.portal.toUpperCase())} Portal (Local PIN Session)</h1>
          <p class="page-sub">Signed in as ${esc(state.user.full_name)} (+91 ${esc(state.user.phone)})${state.user.family_id ? ` | Tenant: ${esc(state.user.family_id)}` : ""}</p>
        </div>
        <button class="btn btn-sm" onclick="doLogout()">Sign Out</button>
      </div>
      <div class="card">
        <strong>Signed in with your 4-digit PIN</strong>
        <p style="margin:8px 0 0;color:#475569;font-size:13.5px;">Your mobile number and 4-digit PIN are verified locally on this device. Once the FastAPI backend is live, this portal will sync live family records, baby logs, safe zones, and gate PINs automatically.</p>
      </div>
      <div class="card">
        <strong>Emergency Helplines (Always Available)</strong>
        <p style="margin:8px 0 0;font-size:13.5px;">Childline India: <strong>1098</strong> | National Emergency: <strong>112</strong> | Police: <strong>100</strong></p>
      </div>
    `;
    return;
  }

  try {
    if (state.portal === "parent") await renderParent();
    else if (state.portal === "child") await renderChild();
    else await renderSchool();
  } catch (e) {
    main.innerHTML = `<div class="card">${esc(e.message)}</div>`;
  }
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
render();
