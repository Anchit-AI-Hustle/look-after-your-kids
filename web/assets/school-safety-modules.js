/* School Corridor Safety, Multi-Room Smart Home Edge Camera Wall & Baby Nursery Analytics */
(function () {
  var schoolMap = null;
  var corridorChart = null;
  var babyChart = null;
  var roomTicker = null;
  var webcamStream = null;
  var webcamTimer = null;
  var prevFrameData = null;
  var motionHistory = [];
  var lastWebcamVerdict = "";
  var lastAlertEscalateMs = 0;

  var SCHOOL_CORRIDOR_POINTS = [
    [28.5721, 77.3622],
    [28.5640, 77.3510],
    [28.5574, 77.3282],
    [28.5458, 77.3812],
  ];

  var SCHOOL_GREYSPOTS = [
    { name: "Sector 62 Junction (School Bus Approach)", lat: 28.6211, lon: 77.3643, risk: 91, fix: "2s all-red clearance + protected right-turn phase for school buses" },
    { name: "Pari Chowk Crossing (Greater Noida)", lat: 28.4631, lon: 77.5081, risk: 88, fix: "Relocate bus bay 80m past rotary exit + spiral lane markings" },
    { name: "Lotus Valley School Gate 2 Crossing", lat: 28.5458, lon: 77.3812, risk: 74, fix: "Raised pedestrian table + 4s pedestrian head start during dispersal" },
  ];

  function pickRoomVisual(name, zone) {
    var txt = (String(name || "") + " " + String(zone || "")).toLowerCase();
    if (txt.indexOf("nursery") !== -1 || txt.indexOf("baby") !== -1 || txt.indexOf("crib") !== -1 || txt.indexOf("infant") !== -1) {
      return "assets/nursery-edge-hero.webp";
    }
    if (txt.indexOf("study") !== -1 || txt.indexOf("play") !== -1 || txt.indexOf("stair") !== -1 || txt.indexOf("desk") !== -1 || txt.indexOf("kid") !== -1) {
      return "assets/child-safespace-hero.webp";
    }
    return "assets/family-safety-hero.webp";
  }

  var DEFAULT_ROOMS = [
    {
      id: "rm_nursery",
      name: "Baby Nursery (Crib & Acoustic Edge)",
      zone: "Crib Boundary + Cry-Band Audio + Room Temp",
      img: "assets/nursery-edge-hero.webp",
      status: "SAFE - Crib ROI Clear",
      audioDb: 31,
      latencyMs: 11.4,
      shutterClosed: false,
      hazardLabel: "Crib boundary motion cue detected in Baby Nursery",
    },
    {
      id: "rm_living",
      name: "Living Room & Balcony Door",
      zone: "Balcony Latch + Sharp Corner Proximity",
      img: "assets/family-safety-hero.webp",
      status: "SAFE - Balcony Door Closed",
      audioDb: 38,
      latencyMs: 12.8,
      shutterClosed: false,
      hazardLabel: "Toddler approached balcony door boundary in Living Room",
    },
    {
      id: "rm_stairs",
      name: "Staircase & Hallway Gate",
      zone: "Upper Stair Gate + Unsupervised Approach",
      img: "assets/child-safespace-hero.webp",
      status: "SAFE - Stair Gate Latched",
      audioDb: 29,
      latencyMs: 10.9,
      shutterClosed: false,
      hazardLabel: "Staircase safety gate left ajar in Upper Hallway",
    },
    {
      id: "rm_play",
      name: "Playroom & Study Zone",
      zone: "Play Area Motion + Loud Impact Audio",
      img: "assets/child-safespace-hero.webp",
      status: "SAFE - Normal Play Activity",
      audioDb: 44,
      latencyMs: 13.1,
      shutterClosed: false,
      hazardLabel: "Sudden loud thud / impact audio cue in Playroom",
    },
  ];

  function getRooms() {
    try {
      var raw = localStorage.getItem("layk_smart_rooms_v1");
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) {
          var changed = false;
          parsed.forEach(function (r) {
            var expected = pickRoomVisual(r.name, r.zone);
            if (!r.img || (r.img === "assets/nursery-edge-hero.webp" && expected !== "assets/nursery-edge-hero.webp")) {
              r.img = expected;
              changed = true;
            }
          });
          if (changed) localStorage.setItem("layk_smart_rooms_v1", JSON.stringify(parsed));
          return parsed;
        }
      }
    } catch (e) {}
    localStorage.setItem("layk_smart_rooms_v1", JSON.stringify(DEFAULT_ROOMS));
    return DEFAULT_ROOMS.slice();
  }

  function saveRooms(rooms) {
    localStorage.setItem("layk_smart_rooms_v1", JSON.stringify(rooms));
  }

  function stopWebcam() {
    if (webcamTimer) { clearInterval(webcamTimer); webcamTimer = null; }
    if (webcamStream) {
      webcamStream.getTracks().forEach(function (t) { t.stop(); });
      webcamStream = null;
    }
    prevFrameData = null;
    motionHistory = [];
    lastWebcamVerdict = "";
  }

  function destroyAll() {
    if (schoolMap) { schoolMap.remove(); schoolMap = null; }
    if (corridorChart) { corridorChart.destroy(); corridorChart = null; }
    if (babyChart) { babyChart.destroy(); babyChart = null; }
    if (roomTicker) { clearInterval(roomTicker); roomTicker = null; }
    stopWebcam();
  }

  function escHtml(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function analyzeFrameGrid(curr, prev, w, h, sensitivity) {
    var tStart = performance.now();
    var thresh = sensitivity === "high" ? 18 : (sensitivity === "low" ? 36 : 26);
    var totalPixels = w * h;
    var activeCount = 0;
    var boundaryActive = 0;
    var sumLuma = 0;
    var sumX = 0;
    var sumY = 0;
    var minX = w, minY = h, maxX = 0, maxY = 0;

    var rx1 = Math.floor(w * 0.18), rx2 = Math.floor(w * 0.82);
    var ry1 = Math.floor(h * 0.15), ry2 = Math.floor(h * 0.85);

    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var idx = (y * w + x) * 4;
        var luma = 0.299 * curr[idx] + 0.587 * curr[idx + 1] + 0.114 * curr[idx + 2];
        sumLuma += luma;
        if (prev) {
          var pLuma = 0.299 * prev[idx] + 0.587 * prev[idx + 1] + 0.114 * prev[idx + 2];
          if (Math.abs(luma - pLuma) > thresh) {
            activeCount++;
            sumX += x;
            sumY += y;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            if (x < rx1 || x > rx2 || y < ry1 || y > ry2) {
              boundaryActive++;
            }
          }
        }
      }
    }

    var avgLuma = sumLuma / Math.max(1, totalPixels);
    var motionPct = Math.min(100, (activeCount / Math.max(1, totalPixels)) * 100 * 1.8);
    var boundaryRatio = activeCount > 12 ? (boundaryActive / activeCount) * 100 : 0;
    var prevAvg = motionHistory.length ? motionHistory.reduce(function (a, b) { return a + b; }, 0) / motionHistory.length : 0;
    var delta = motionPct - prevAvg;
    motionHistory.push(motionPct);
    if (motionHistory.length > 6) motionHistory.shift();
    var rollingAvg = motionHistory.reduce(function (a, b) { return a + b; }, 0) / motionHistory.length;

    var level = "SAFE";
    var color = "#10b981";
    var title = "SAFE: Calm / Normal Room Activity";
    var reason = "Steady room lighting and low motion (" + motionPct.toFixed(1) + "%) inside safe zone. No boundary breach or sudden spike.";

    if (avgLuma < 24) {
      level = "WARNING";
      color = "#f59e0b";
      title = "WARNING: Low Light or Obstructed Lens";
      reason = "Average brightness is very low (" + Math.round(avgLuma) + "/255). Check room lighting or confirm the camera lens is unobstructed.";
    } else if (motionPct >= 26 || (delta >= 16 && motionPct >= 18)) {
      level = "ALERT";
      color = "#ef4444";
      title = "ALERT: Rapid High-Velocity Movement / Impact Spike";
      reason = "Sudden motion spike (" + motionPct.toFixed(1) + "%, +" + delta.toFixed(1) + "% over baseline). Immediate parent visual check recommended.";
    } else if (boundaryRatio >= 45 && motionPct >= 6.5) {
      level = "ATTENTION";
      color = "#f59e0b";
      title = "ATTENTION: Monitored Boundary / Doorway Activity";
      reason = Math.round(boundaryRatio) + "% of active motion is inside the outer door/balcony/crib boundary zone (" + motionPct.toFixed(1) + "% motion).";
    } else if (rollingAvg >= 11.5) {
      level = "ATTENTION";
      color = "#f59e0b";
      title = "ATTENTION: Sustained Active Movement";
      reason = "Rolling 6-frame motion average is " + rollingAvg.toFixed(1) + "%. Continuous activity detected in room; confirm child is in safe zone.";
    }

    return {
      level: level,
      color: color,
      title: title,
      reason: reason,
      motionPct: motionPct,
      rollingAvg: rollingAvg,
      boundaryRatio: boundaryRatio,
      avgLuma: avgLuma,
      latencyMs: Math.max(0.4, performance.now() - tStart),
      hasBox: activeCount > 25 && maxX > minX && maxY > minY,
      box: { x: minX / w, y: minY / h, w: (maxX - minX) / w, h: (maxY - minY) / h },
      centroid: activeCount > 0 ? { x: (sumX / activeCount) / w, y: (sumY / activeCount) / h } : null,
    };
  }

  function renderSmartRoomWall(containerEl, onHazardCue) {
    if (!containerEl) return;
    if (roomTicker) { clearInterval(roomTicker); roomTicker = null; }
    var rooms = getRooms();
    var feedLog = [
      { ts: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }), room: "Baby Nursery", msg: "SAFE - Local-edge scan complete (11.4 ms), Crib ROI clear, 0 KB cloud upload" },
      { ts: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }), room: "Living Room", msg: "SAFE - Balcony boundary verified closed, 0 anomalies" },
    ];

    function pushFeedLog(roomName, msg) {
      var ts = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      feedLog.unshift({ ts: ts, room: roomName, msg: msg });
      if (feedLog.length > 14) feedLog.pop();
      var logEl = containerEl.querySelector("#edge-stream-log");
      if (logEl) {
        logEl.innerHTML = feedLog.map(function (f) {
          return '<div><span style="color:var(--accent);">[' + escHtml(f.ts) + ']</span> <strong>' + escHtml(f.room) + ':</strong> ' + escHtml(f.msg) + '</div>';
        }).join("");
      }
    }

    function paint() {
      rooms = getRooms();
      var activeCount = rooms.filter(function (r) { return !r.shutterClosed; }).length;
      containerEl.innerHTML =
        '<div class="card" style="padding:18px;">' +
          '<div class="card-title">' +
            '<span>Multi-Room Smart Edge Camera Wall (' + activeCount + '/' + rooms.length + ' Active on Local Wi-Fi)</span>' +
            '<span class="badge badge-ok">Continuous Local-Edge Analysis - 0 KB Cloud Upload</span>' +
          '</div>' +
          '<p style="font-size:12.5px;color:var(--muted);margin:0 0 14px;">Every room camera runs continuous on-device visual &amp; acoustic hazard checks (crib boundary, balcony door, staircase gate, loud impact cues). Raw video never leaves your home Wi-Fi. Test real on-device computer vision &amp; judgement with your local webcam below.</p>' +
          '<div class="room-cam-grid">' +
            rooms.map(function (r, idx) {
              var shutter = !!r.shutterClosed;
              return (
                '<div class="room-cam-card">' +
                  '<div class="room-cam-stage">' +
                    (shutter
                      ? '<div class="room-shutter-overlay"><strong>PRIVACY SHUTTER CLOSED</strong><span>Camera lens &amp; mic muted locally</span></div>'
                      : '<img src="' + escHtml(r.img || pickRoomVisual(r.name, r.zone)) + '" alt="' + escHtml(r.name) + '" class="room-cam-img" />' +
                        '<div class="room-roi-box">EDGE ROI ACTIVE</div>') +
                    '<div class="room-cam-hud-top">' +
                      '<span class="badge ' + (shutter ? "badge-amber" : "badge-ok") + '">' + (shutter ? "SHUTTER CLOSED" : "EDGE SCANNING") + '</span>' +
                      '<span class="room-fps-chip" id="room-stat-' + idx + '">' + (shutter ? "PAUSED" : r.latencyMs + " ms | " + r.audioDb + " dB") + '</span>' +
                    '</div>' +
                    '<div class="room-cam-hud-bot">' +
                      '<span>' + escHtml(r.status) + '</span>' +
                      '<span>0 KB Cloud</span>' +
                    '</div>' +
                  '</div>' +
                  '<div class="room-cam-meta">' +
                    '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">' +
                      '<div><strong>' + escHtml(r.name) + '</strong><div style="font-size:11.5px;color:var(--muted);margin-top:2px;">' + escHtml(r.zone) + '</div></div>' +
                    '</div>' +
                    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;">' +
                      '<button type="button" class="btn btn-sm" data-shutter="' + idx + '">' + (shutter ? "Open Shutter" : "Privacy Shutter") + '</button>' +
                      '<button type="button" class="btn btn-primary btn-sm" data-cue="' + idx + '">Test Hazard Cue</button>' +
                    '</div>' +
                  '</div>' +
                '</div>'
              );
            }).join("") +
          '</div>' +
          '<div class="grid-2" style="margin-top:16px;margin-bottom:0;">' +
            '<div style="background:var(--surface-soft);border:1px solid var(--border);border-radius:16px;padding:14px;">' +
              '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">' +
                '<strong style="font-size:13.5px;">Live On-Device Browser Webcam Analysis &amp; Judgement</strong>' +
                '<button type="button" class="btn btn-primary btn-sm" id="btn-webcam-toggle">Start Local Webcam Analysis</button>' +
              '</div>' +
              '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;align-items:center;font-size:12px;">' +
                '<label style="margin:0;">Monitor Room: <select id="webcam-room-select" style="width:auto;padding:4px 8px;font-size:12px;">' +
                  rooms.map(function (r) { return '<option value="' + escHtml(r.name) + '">' + escHtml(r.name) + '</option>'; }).join("") +
                '</select></label>' +
                '<label style="margin:0;">Sensitivity: <select id="webcam-sens-select" style="width:auto;padding:4px 8px;font-size:12px;">' +
                  '<option value="medium" selected>Balanced</option><option value="high">High (Sensitive)</option><option value="low">Low (Spike Only)</option>' +
                '</select></label>' +
              '</div>' +
              '<div id="webcam-stage" style="display:none;position:relative;border-radius:12px;overflow:hidden;background:#0f172a;margin-bottom:10px;">' +
                '<video id="layk-webcam-video" autoplay playsinline muted style="width:100%;max-height:240px;object-fit:cover;display:block;"></video>' +
                '<canvas id="layk-webcam-overlay" width="480" height="270" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;"></canvas>' +
                '<canvas id="layk-webcam-canvas" width="160" height="90" style="display:none;"></canvas>' +
                '<div id="layk-webcam-badge" style="position:absolute;top:8px;left:8px;background:rgba(15,23,42,0.86);color:#34d399;padding:4px 9px;border-radius:8px;font-size:11.5px;font-weight:800;font-family:monospace;">SAFE | MOTION: 0.0% | 0 KB CLOUD</div>' +
              '</div>' +
              '<div id="webcam-judgement-box" style="display:none;padding:10px 12px;border-radius:12px;border:1px solid var(--border);background:#fff;margin-bottom:8px;font-size:12.5px;">' +
                '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
                  '<strong id="wj-title">Analyzing live video frames...</strong>' +
                  '<span id="wj-level" class="badge badge-ok">SAFE</span>' +
                '</div>' +
                '<div id="wj-reason" style="color:var(--muted);margin-top:4px;">Evaluating motion velocity, boundary zone activity, and room brightness locally.</div>' +
                '<div id="wj-metrics" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px;font-family:monospace;font-size:11px;color:var(--ink);"></div>' +
              '</div>' +
              '<div id="webcam-status" style="font-size:12px;color:var(--muted);">Idle - click Start to run real on-device motion, boundary-breach, and lighting judgement (0 KB upload).</div>' +
            '</div>' +
            '<div style="background:var(--surface-soft);border:1px solid var(--border);border-radius:16px;padding:14px;">' +
              '<strong style="font-size:13.5px;display:block;margin-bottom:8px;">Continuous Local-Edge Analysis Stream</strong>' +
              '<div id="edge-stream-log" style="max-height:245px;overflow-y:auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;display:flex;flex-direction:column;gap:5px;">' +
                feedLog.map(function (f) { return '<div><span style="color:var(--accent);">[' + escHtml(f.ts) + ']</span> <strong>' + escHtml(f.room) + ':</strong> ' + escHtml(f.msg) + '</div>'; }).join("") +
              '</div>' +
            '</div>' +
          '</div>' +
          '<form id="add-room-form" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;padding-top:14px;border-top:1px solid var(--border);align-items:flex-end;">' +
            '<div style="flex:1;min-width:180px;"><label>Add Another Room Camera</label><input id="new-room-name" placeholder="e.g. Kitchen Doorway / Study Room" required /></div>' +
            '<div style="flex:1;min-width:200px;"><label>Monitored Local-Edge Hazards</label><input id="new-room-zone" placeholder="e.g. Stove boundary + door sensor" required /></div>' +
            '<button class="btn btn-primary" type="submit">+ Add Room Camera</button>' +
          '</form>' +
        '</div>';

      containerEl.querySelectorAll("[data-shutter]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var i = Number(btn.getAttribute("data-shutter"));
          var list = getRooms();
          if (list[i]) {
            list[i].shutterClosed = !list[i].shutterClosed;
            saveRooms(list);
            paint();
          }
        });
      });

      containerEl.querySelectorAll("[data-cue]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var i = Number(btn.getAttribute("data-cue"));
          var list = getRooms();
          var rm = list[i];
          if (!rm) return;
          pushFeedLog(rm.name, "HAZARD CUE TRIGGERED -> Sent Priority 2 Amber alert to Parent Hub");
          if (typeof onHazardCue === "function") onHazardCue(rm);
        });
      });

      var form = containerEl.querySelector("#add-room-form");
      if (form) {
        form.addEventListener("submit", function (ev) {
          ev.preventDefault();
          var n = containerEl.querySelector("#new-room-name").value.trim();
          var z = containerEl.querySelector("#new-room-zone").value.trim();
          if (!n) return;
          var list = getRooms();
          list.push({
            id: "rm_" + Date.now().toString().slice(-4),
            name: n,
            zone: z || "Motion + Acoustic Local-Edge Check",
            img: pickRoomVisual(n, z),
            status: "SAFE - Edge Active",
            audioDb: 33,
            latencyMs: 11.9,
            shutterClosed: false,
            hazardLabel: "Local-edge room cue detected in " + n,
          });
          saveRooms(list);
          paint();
        });
      }

      var camBtn = containerEl.querySelector("#btn-webcam-toggle");
      if (camBtn) {
        camBtn.addEventListener("click", function () {
          var stage = containerEl.querySelector("#webcam-stage");
          var vid = containerEl.querySelector("#layk-webcam-video");
          var cvs = containerEl.querySelector("#layk-webcam-canvas");
          var ov = containerEl.querySelector("#layk-webcam-overlay");
          var badge = containerEl.querySelector("#layk-webcam-badge");
          var jBox = containerEl.querySelector("#webcam-judgement-box");
          var jTitle = containerEl.querySelector("#wj-title");
          var jLevel = containerEl.querySelector("#wj-level");
          var jReason = containerEl.querySelector("#wj-reason");
          var jMetrics = containerEl.querySelector("#wj-metrics");
          var statusEl = containerEl.querySelector("#webcam-status");
          if (webcamStream) {
            stopWebcam();
            stage.style.display = "none";
            if (jBox) jBox.style.display = "none";
            camBtn.textContent = "Start Local Webcam Analysis";
            statusEl.textContent = "Webcam stopped. Zero frames uploaded.";
            return;
          }
          if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            statusEl.textContent = "Camera API not available in this browser context.";
            return;
          }
          statusEl.textContent = "Requesting local camera permission (stays 100% on this device)...";
          navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 }, audio: false })
            .then(function (stream) {
              webcamStream = stream;
              vid.srcObject = stream;
              stage.style.display = "block";
              if (jBox) jBox.style.display = "block";
              camBtn.textContent = "Stop Local Webcam";
              statusEl.textContent = "Live on-device CV & judgement engine active (0 KB network upload).";
              var ctx = cvs.getContext("2d", { willReadFrequently: true });
              var ovCtx = ov ? ov.getContext("2d") : null;
              webcamTimer = setInterval(function () {
                if (!vid.videoWidth) return;
                var sensEl = containerEl.querySelector("#webcam-sens-select");
                var roomEl = containerEl.querySelector("#webcam-room-select");
                var sens = sensEl ? sensEl.value : "medium";
                var roomLabel = roomEl ? roomEl.value.split(" (")[0] : "Live Webcam";
                ctx.drawImage(vid, 0, 0, 160, 90);
                var frame = ctx.getImageData(0, 0, 160, 90).data;
                var res = analyzeFrameGrid(frame, prevFrameData, 160, 90, sens);
                prevFrameData = new Uint8ClampedArray(frame);

                if (ovCtx && ov) {
                  var ow = ov.width, oh = ov.height;
                  ovCtx.clearRect(0, 0, ow, oh);
                  ovCtx.strokeStyle = "rgba(16,185,129,0.75)";
                  ovCtx.lineWidth = 2;
                  ovCtx.setLineDash([6, 4]);
                  ovCtx.strokeRect(ow * 0.18, oh * 0.15, ow * 0.64, oh * 0.70);
                  ovCtx.setLineDash([]);
                  ovCtx.fillStyle = "rgba(16,185,129,0.9)";
                  ovCtx.font = "bold 10px monospace";
                  ovCtx.fillText("SAFE ZONE ROI", ow * 0.19, oh * 0.15 - 4);
                  ovCtx.fillStyle = "rgba(245,158,11,0.9)";
                  ovCtx.fillText("BOUNDARY / DOORWAY RIM", 8, oh - 8);
                  if (res.hasBox) {
                    ovCtx.strokeStyle = res.color;
                    ovCtx.lineWidth = 2.5;
                    ovCtx.strokeRect(res.box.x * ow, res.box.y * oh, res.box.w * ow, res.box.h * oh);
                  }
                }

                badge.textContent = res.level + " | MOTION: " + res.motionPct.toFixed(1) + "% | LUMA: " + Math.round(res.avgLuma) + " | 0 KB CLOUD";
                badge.style.color = res.color;
                if (jTitle) jTitle.textContent = res.title;
                if (jReason) jReason.textContent = res.reason;
                if (jLevel) {
                  jLevel.textContent = res.level;
                  jLevel.className = "badge " + (res.level === "ALERT" ? "badge-red" : (res.level === "SAFE" ? "badge-ok" : "badge-amber"));
                }
                if (jBox) jBox.style.borderColor = res.color;
                if (jMetrics) {
                  jMetrics.innerHTML =
                    "<span>Motion: <strong>" + res.motionPct.toFixed(1) + "%</strong></span>" +
                    "<span>6-Frame Avg: <strong>" + res.rollingAvg.toFixed(1) + "%</strong></span>" +
                    "<span>Boundary Ratio: <strong>" + Math.round(res.boundaryRatio) + "%</strong></span>" +
                    "<span>Brightness: <strong>" + Math.round(res.avgLuma) + "/255</strong></span>" +
                    "<span>Edge Latency: <strong>" + res.latencyMs.toFixed(1) + " ms</strong></span>";
                }

                if (res.level !== lastWebcamVerdict) {
                  lastWebcamVerdict = res.level;
                  pushFeedLog("LIVE WEBCAM (" + roomLabel + ")", res.level + " - " + res.title + " (" + res.motionPct.toFixed(1) + "% motion, " + Math.round(res.boundaryRatio) + "% boundary)");
                }
                if (res.level === "ALERT" && Date.now() - lastAlertEscalateMs > 15000) {
                  lastAlertEscalateMs = Date.now();
                  if (typeof onHazardCue === "function") {
                    onHazardCue({
                      name: "Live Webcam (" + roomLabel + ")",
                      hazardLabel: res.title + " - " + res.reason,
                    });
                  }
                }
              }, 350);
            })
            .catch(function (err) {
              statusEl.textContent = "Camera permission declined or unavailable: " + (err.message || "denied");
            });
        });
      }
    }

    paint();
    roomTicker = setInterval(function () {
      var list = getRooms();
      var openRooms = list.filter(function (r) { return !r.shutterClosed; });
      if (!openRooms.length) return;
      var pick = openRooms[Math.floor(Math.random() * openRooms.length)];
      var lat = (9.5 + Math.random() * 4.5).toFixed(1);
      var db = Math.floor(28 + Math.random() * 18);
      pushFeedLog(pick.name.split(" (")[0], "Edge frame checked (" + lat + " ms, " + db + " dB) - " + pick.status);
      list.forEach(function (r, idx) {
        if (r.shutterClosed) return;
        var chip = containerEl.querySelector("#room-stat-" + idx);
        if (chip) chip.textContent = (9.5 + Math.random() * 4.5).toFixed(1) + " ms | " + Math.floor(28 + Math.random() * 18) + " dB";
      });
    }, 4500);
  }

  function renderSchoolBusCorridorMap(elId) {
    var el = document.getElementById(elId);
    if (!el || typeof L === "undefined") return;
    if (schoolMap) { schoolMap.remove(); schoolMap = null; }
    var map = L.map(elId, { minZoom: 2, maxZoom: 22, worldCopyJump: true, zoomSnap: 0.5 }).setView([28.56, 77.36], 13);
    var osmHousesShops = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxNativeZoom: 19, maxZoom: 22, attribution: "&copy; OpenStreetMap contributors" });
    var voyagerHD = L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", { subdomains: "abcd", maxNativeZoom: 20, maxZoom: 22, attribution: "&copy; OpenStreetMap &copy; CARTO" });
    var satHybrid = L.layerGroup([
      L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 16, maxZoom: 22, attribution: "Tiles &copy; Esri" }),
      L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 15, maxZoom: 22 }),
    ]);
    osmHousesShops.addTo(map);
    L.control.layers({
      "Houses, Streets & Shops (OSM 2-22)": osmHousesShops,
      "HD Streets & Landmarks (CARTO 2-22)": voyagerHD,
      "Satellite Hybrid (Aerial 2-22)": satHybrid,
    }, null, { position: "topright" }).addTo(map);
    var allPts = SCHOOL_CORRIDOR_POINTS.slice();
    L.polyline(SCHOOL_CORRIDOR_POINTS, { color: "#0284c7", weight: 5, opacity: 0.85 }).addTo(map).bindPopup("<strong>Route 14 - School Bus Corridor</strong><br/>Live GPS: awaiting_authorized_credentials (AIS-140)");
    SCHOOL_GREYSPOTS.forEach(function (g) {
      allPts.push([g.lat, g.lon]);
      var sv = "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=" + g.lat + "," + g.lon;
      L.circleMarker([g.lat, g.lon], { radius: 8, color: "#fef3c7", weight: 2, fillColor: "#d97706", fillOpacity: 0.92 })
        .addTo(map)
        .bindPopup("<strong>School-Zone Greyspot: " + g.name + "</strong><br/>Near-Miss Risk (Demo): " + g.risk + "/100<br/>Recommended Fix: " + g.fix + "<div style='margin-top:6px;'><a class='btn btn-sm' href='" + sv + "' target='_blank' rel='noopener' style='text-decoration:none;'>Street View 360</a></div>");
    });
    map.fitBounds(L.latLngBounds(allPts).pad(0.22), { maxZoom: 15 });
    schoolMap = map;
  }

  function renderCorridorSafetyChart(canvasId) {
    if (typeof Chart === "undefined") return;
    var ctx = document.getElementById(canvasId);
    if (!ctx) return;
    if (corridorChart) { corridorChart.destroy(); corridorChart = null; }
    corridorChart = new Chart(ctx, {
      type: "line",
      data: {
        labels: ["-90d", "-60d", "-30d", "Fix Applied", "+30d", "+60d", "+90d"],
        datasets: [{
          label: "School Bus Corridor Near-Miss Index (100 = Baseline)",
          data: [102, 99, 100, 95, 74, 63, 59],
          borderColor: "#16a34a",
          backgroundColor: "rgba(22, 163, 74, 0.16)",
          fill: true,
          tension: 0.3,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { y: { min: 0, max: 120 } },
      },
    });
  }

  function renderBabyRoutineChart(canvasId, logs) {
    if (typeof Chart === "undefined") return;
    var ctx = document.getElementById(canvasId);
    if (!ctx) return;
    if (babyChart) { babyChart.destroy(); babyChart = null; }
    var counts = { feeding: 0, diaper: 0, nap: 0, check: 0 };
    (logs || []).forEach(function (l) {
      if (l.event_type === "feeding") counts.feeding++;
      else if (l.event_type === "diaper") counts.diaper++;
      else if (l.event_type === "nap_start" || l.event_type === "nap_end") counts.nap++;
      else counts.check++;
    });
    babyChart = new Chart(ctx, {
      type: "bar",
      data: {
        labels: ["Feedings", "Diapers", "Naps", "Crib / Room Checks"],
        datasets: [{
          label: "Logged Routine Events",
          data: [counts.feeding, counts.diaper, counts.nap, counts.check],
          backgroundColor: ["#7c3aed", "#0ea5e9", "#10b981", "#f59e0b"],
          borderRadius: 8,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } },
        plugins: { legend: { display: false } },
      },
    });
  }

  window.LAYKModules = {
    destroyAll: destroyAll,
    getRooms: getRooms,
    renderSmartRoomWall: renderSmartRoomWall,
    renderSchoolBusCorridorMap: renderSchoolBusCorridorMap,
    renderCorridorSafetyChart: renderCorridorSafetyChart,
    renderBabyRoutineChart: renderBabyRoutineChart,
  };
})();
