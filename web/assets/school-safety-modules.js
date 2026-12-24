/* School Corridor Safety & Baby Nursery Analytics merged into Look After Your Kids */
(function () {
  var schoolMap = null;
  var corridorChart = null;
  var babyChart = null;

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

  function destroyAll() {
    if (schoolMap) { schoolMap.remove(); schoolMap = null; }
    if (corridorChart) { corridorChart.destroy(); corridorChart = null; }
    if (babyChart) { babyChart.destroy(); babyChart = null; }
  }

  function renderSchoolBusCorridorMap(elId) {
    var el = document.getElementById(elId);
    if (!el || typeof L === "undefined") return;
    if (schoolMap) { schoolMap.remove(); schoolMap = null; }
    var map = L.map(elId, { minZoom: 2, maxZoom: 22, worldCopyJump: true, zoomSnap: 0.5 }).setView([28.56, 77.36], 12);
    var osm = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxNativeZoom: 18, maxZoom: 22, attribution: "&copy; OpenStreetMap contributors" });
    var sat = L.layerGroup([
      L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 16, maxZoom: 22, attribution: "Tiles &copy; Esri" }),
      L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 15, maxZoom: 22 }),
    ]);
    osm.addTo(map);
    L.control.layers({ "Street Map (OSM)": osm, "Satellite Hybrid (HD)": sat }, null, { position: "topright" }).addTo(map);
    var allPts = SCHOOL_CORRIDOR_POINTS.slice();
    L.polyline(SCHOOL_CORRIDOR_POINTS, { color: "#0284c7", weight: 5, opacity: 0.85 }).addTo(map).bindPopup("<strong>Route 14 - School Bus Corridor</strong><br/>Live GPS: awaiting_authorized_credentials (AIS-140)");
    SCHOOL_GREYSPOTS.forEach(function (g) {
      allPts.push([g.lat, g.lon]);
      L.circleMarker([g.lat, g.lon], { radius: 8, color: "#fef3c7", weight: 2, fillColor: "#d97706", fillOpacity: 0.92 })
        .addTo(map)
        .bindPopup("<strong>School-Zone Greyspot: " + g.name + "</strong><br/>Near-Miss Risk (Demo): " + g.risk + "/100<br/>Recommended Fix: " + g.fix);
    });
    map.fitBounds(L.latLngBounds(allPts).pad(0.22), { maxZoom: 14 });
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
    renderSchoolBusCorridorMap: renderSchoolBusCorridorMap,
    renderCorridorSafetyChart: renderCorridorSafetyChart,
    renderBabyRoutineChart: renderBabyRoutineChart,
  };
})();
