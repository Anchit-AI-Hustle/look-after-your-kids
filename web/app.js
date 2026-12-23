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
  if (!res.ok) throw new Error(data.detail || `Request failed (${res.status})`);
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

function defaultCredsForPortal(p) {
  if (p === "child") return ["child@layk.local", "LaykChild#2026!"];
  if (p === "school") return ["school@layk.local", "LaykSchool#2026!"];
  return ["parent@layk.local", "LaykParent#2026!"];
}

function needsAuth() {
  if (!state.token || !state.user) return true;
  if (state.portal === "parent" && state.user.role !== "parent") return true;
  if (state.portal === "child" && state.user.role !== "child") return true;
  if (state.portal === "school" && !["school_admin", "safeguarding_officer", "transport_operator"].includes(state.user.role)) return true;
  return false;
}

async function doLogin(ev) {
  ev.preventDefault();
  try {
    const data = await apiFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: document.getElementById("l-email").value,
        password: document.getElementById("l-pass").value,
      }),
    });
    state.token = data.access_token;
    state.user = data.user;
    localStorage.setItem("layk_token", state.token);
    localStorage.setItem("layk_user", JSON.stringify(state.user));
    render();
  } catch (e) {
    document.getElementById("l-err").textContent = e.message;
  }
}

function doLogout() {
  state.token = "";
  state.user = null;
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
    const data = await apiFetch("/api/parent/baby/ch_baby_01");
    main.innerHTML = `
      <h1 class="page-title">Baby &amp; Infant Nursery Hub (0-3 yrs)</h1>
      <p class="page-sub">${esc(data.nursery_edge_status)} - ${esc(data.disclaimer)}</p>
      <div class="card"><strong>Routine Guidance:</strong><p style="margin:6px 0 0;">${esc(data.routine_nudge)}</p></div>
      <div class="card">
        <strong>Log Feeding / Diaper / Nap Event</strong>
        <form class="form-grid" onsubmit="logBabyEvent(event)" style="margin-top:8px;">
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
    main.innerHTML = `<h1 class="page-title">Children &amp; DPDP Act Consent Manager</h1><div class="card">${data.children.map((c) => `<div><strong>${esc(c.display_name)}</strong> (${esc(c.age_band)}) - DPDP Consent: <span class="badge badge-ok">${c.dpdp_verifiable_parental_consent ? 'Verified' : 'Missing'}</span></div>`).join("")}</div>`;
    return;
  }

  const contacts = await apiFetch("/api/parent/contacts");
  main.innerHTML = `<h1 class="page-title">Emergency Contacts &amp; DPDP Export</h1><div class="card">${contacts.contacts.map((c) => `<div>#${esc(c.priority)} <strong>${esc(c.name)}</strong> (${esc(c.relation)}): ${esc(c.phone)}</div>`).join("")}</div>`;
}

async function logBabyEvent(ev) {
  ev.preventDefault();
  await apiFetch("/api/parent/baby/logs", {
    method: "POST",
    body: JSON.stringify({
      child_id: "ch_baby_01",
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
    main.innerHTML = `<h1 class="page-title">Need Help? Confidential Report</h1><div class="card"><form class="form-grid" onsubmit="submitChildReport(event)"><select id="cr-cat"><option value="bullying">Bullying</option><option value="cyberbullying">Cyberbullying</option><option value="unsafe_link">Unsafe Link</option><option value="other">Something uncomfortable</option></select><textarea id="cr-desc" rows="3" required placeholder="Tell a trusted adult what happened"></textarea><button class="btn btn-primary" type="submit">Send Privately</button></form><div id="cr-out" style="margin-top:8px;"></div></div>`;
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
    const [em, pw] = defaultCredsForPortal(state.portal);
    main.innerHTML = `
      <h1 class="page-title">Sign In (${esc(state.portal)} portal)</h1>
      <div class="card">
        <form class="form-grid" onsubmit="doLogin(event)">
          <div><label>Email</label><input id="l-email" value="${esc(em)}" required /></div>
          <div><label>Password</label><input id="l-pass" type="password" value="${esc(pw)}" required /></div>
          <button class="btn btn-primary" type="submit">Sign In</button>
          <div id="l-err" style="color:#dc2626;font-size:13px;"></div>
        </form>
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
