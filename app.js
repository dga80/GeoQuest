(() => {
  const container = document.getElementById("globe-container");
  const labelsLayer = document.getElementById("labels-layer");

  const modeSelect = document.getElementById("mode-select");
  const scopeSelect = document.getElementById("scope-select");
  const levelSelect = document.getElementById("level-select");
  const levelWrap = document.getElementById("level-wrap");
  const startBtn = document.getElementById("start-btn");
  const reviewBtn = document.getElementById("review-btn");

  const questionPanel = document.getElementById("question-panel");
  const atlasPanel = document.getElementById("atlas-panel");
  const qLevelBadge = document.getElementById("q-level-badge");
  const qScopeBadge = document.getElementById("q-scope-badge");
  const questionText = document.getElementById("question-text");
  const interactionArea = document.getElementById("interaction-area");
  const feedbackBox = document.getElementById("feedback-box");
  const feedbackText = document.getElementById("feedback-text");
  const feedbackDetail = document.getElementById("feedback-detail");
  const nextBtn = document.getElementById("next-btn");

  const scoreVal = document.getElementById("score-val");
  const streakVal = document.getElementById("streak-val");
  const timerLabel = document.getElementById("timer-label");
  const timerVal = document.getElementById("timer-val");
  const progressVal = document.getElementById("progress-val");
  const recordVal = document.getElementById("record-val");
  const mapTooltip = document.getElementById("map-tooltip");

  // --- Persistencia local ---
  const STORAGE_KEY = "geoquest_v2_stats";
  let userStats = loadStats();

  function loadStats() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return { records: {}, mastery: {}, mistakes: [] };
  }

  function saveStats() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(userStats));
    } catch (_) {}
    updateReviewButton();
  }

  function recordOutcome(id, isCorrect) {
    if (!userStats.mastery[id]) userStats.mastery[id] = { ok: 0, fail: 0 };
    if (isCorrect) {
      userStats.mastery[id].ok += 1;
      userStats.mistakes = userStats.mistakes.filter((m) => m !== id);
    } else {
      userStats.mastery[id].fail += 1;
      if (!userStats.mistakes.includes(id)) userStats.mistakes.push(id);
    }
    saveStats();
  }

  function updateReviewButton() {
    const count = userStats.mistakes.length;
    if (count > 0) {
      reviewBtn.style.display = "block";
      reviewBtn.textContent = `Repasar fallos (${count})`;
    } else {
      reviewBtn.style.display = "none";
    }
  }

  // --- Utilidades geométricas y de texto ---
  function normalizeText(str) {
    return str
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function computeRingsAndBBox(geometry) {
    const rings = [];
    if (geometry.type === "Polygon") {
      rings.push(geometry.coordinates);
    } else if (geometry.type === "MultiPolygon") {
      for (const poly of geometry.coordinates) rings.push(poly);
    }
    let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
    let sumLon = 0, sumLat = 0, count = 0;
    for (const poly of rings) {
      for (const [lon, lat] of poly[0]) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        sumLon += lon;
        sumLat += lat;
        count++;
      }
    }
    return {
      rings,
      bbox: { minLon, maxLon, minLat, maxLat },
      centroid: count > 0 ? { lon: sumLon / count, lat: sumLat / count } : { lon: 0, lat: 0 },
    };
  }

  function pointInRing(lon, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const intersect =
        yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function pointInFeature(lon, lat, geomData) {
    const b = geomData.bbox;
    if (lon < b.minLon || lon > b.maxLon || lat < b.minLat || lat > b.maxLat) return false;
    for (const poly of geomData.rings) {
      if (pointInRing(lon, lat, poly[0])) {
        let inHole = false;
        for (let h = 1; h < poly.length; h++) {
          if (pointInRing(lon, lat, poly[h])) {
            inHole = true;
            break;
          }
        }
        if (!inHole) return true;
      }
    }
    return false;
  }

  // --- Preparación de índices geográficos ---
  const countryFeaturesByIso = new Map();
  const allCountryFeatures = [];
  if (window.COUNTRIES_GEOJSON && window.COUNTRIES_GEOJSON.features) {
    const metaByIso = new Map(GEO_COUNTRIES.map((c) => [c.iso3, c]));
    for (const f of window.COUNTRIES_GEOJSON.features) {
      if (!f.geometry || f.id === "ATA") continue;
      const geomData = computeRingsAndBBox(f.geometry);
      const meta = metaByIso.get(f.id);
      const entry = {
        id: f.id,
        kind: "country",
        name: meta ? meta.name : f.properties.name,
        capital: meta ? meta.capital : "—",
        continent: meta ? meta.continent : "Other",
        level: meta ? meta.level : 3,
        lat: meta ? meta.lat : geomData.centroid.lat,
        lon: meta ? meta.lon : geomData.centroid.lon,
        hasMeta: Boolean(meta),
        geom: geomData,
      };
      countryFeaturesByIso.set(f.id, entry);
      allCountryFeatures.push(entry);
    }
  }

  const spainProvinces = [];
  if (window.SPAIN_PROVINCES_GEOJSON && window.SPAIN_PROVINCES_GEOJSON.features) {
    for (const f of window.SPAIN_PROVINCES_GEOJSON.features) {
      if (!f.geometry) continue;
      const code = f.properties.cod_prov;
      const meta = SPAIN_PROVINCES_META[code];
      if (!meta) continue;
      const geomData = computeRingsAndBBox(f.geometry);
      spainProvinces.push({
        id: `ESP-${code}`,
        code,
        kind: "province",
        name: meta.name,
        capital: meta.capital,
        continent: meta.ccaa,
        level: meta.level,
        lat: geomData.centroid.lat,
        lon: geomData.centroid.lon,
        geom: geomData,
      });
    }
  }

  // --- Three.js: Globo 3D con textura dinámica de polígonos ---
  const GLOBE_RADIUS = 100;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0e13);

  const camera = new THREE.PerspectiveCamera(40, container.clientWidth / container.clientHeight, 0.1, 1000);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.insertBefore(renderer.domElement, labelsLayer);

  scene.add(new THREE.AmbientLight(0xe2e8f0, 0.95));
  const dirLight = new THREE.DirectionalLight(0xffffff, 0.25);
  dirLight.position.set(150, 100, 150);
  scene.add(dirLight);

  // CanvasTexture para rellenar países y provincias en tiempo real
  const texCanvas = document.createElement("canvas");
  texCanvas.width = 4096;
  texCanvas.height = 2048;
  const texCtx = texCanvas.getContext("2d");
  const globeTexture = new THREE.CanvasTexture(texCanvas);
  globeTexture.anisotropy = 4;

  const globeMesh = new THREE.Mesh(
    new THREE.SphereGeometry(GLOBE_RADIUS, 72, 72),
    new THREE.MeshPhongMaterial({ map: globeTexture, shininess: 4 })
  );
  scene.add(globeMesh);

  // Halo atmosférico sutil
  scene.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(GLOBE_RADIUS * 1.015, 64, 64),
      new THREE.MeshBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.07, side: THREE.BackSide })
    )
  );

  const bordersGroup = new THREE.Group();
  const spainBordersGroup = new THREE.Group();
  const overlayGroup = new THREE.Group();
  scene.add(bordersGroup);
  scene.add(spainBordersGroup);
  scene.add(overlayGroup);

  function latLonToVector3(lat, lon, radius = GLOBE_RADIUS) {
    const phi = (90 - lat) * (Math.PI / 180);
    const theta = (lon + 180) * (Math.PI / 180);
    return new THREE.Vector3(
      -radius * Math.sin(phi) * Math.cos(theta),
      radius * Math.cos(phi),
      radius * Math.sin(phi) * Math.sin(theta)
    );
  }

  function vector3ToLatLon(vec) {
    const n = vec.clone().normalize();
    const lat = 90 - (Math.acos(Math.max(-1, Math.min(1, n.y))) * 180) / Math.PI;
    const lon = (Math.atan2(n.z, -n.x) * 180) / Math.PI - 180;
    return { lat, lon: lon < -180 ? lon + 360 : lon };
  }

  function drawPolygonListOnTexture(features, stateMap, defaultFill, strokeColor, lineWidth) {
    const w = texCanvas.width;
    const h = texCanvas.height;
    texCtx.lineWidth = lineWidth;
    texCtx.strokeStyle = strokeColor;

    for (const item of features) {
      const st = stateMap.get(item.id);
      let fill = defaultFill;
      if (st === "correct") fill = "#2e5945";
      else if (st === "hint") fill = "#705428";
      else if (st === "wrong") fill = "#6e3439";
      else if (st === "target") fill = "#35465e";
      else if (st === "hover") fill = "#242e3d";

      texCtx.fillStyle = fill;
      for (const poly of item.geom.rings) {
        texCtx.beginPath();
        for (const ring of poly) {
          ring.forEach(([lon, lat], idx) => {
            const x = ((lon + 180) / 360) * w;
            const y = ((90 - lat) / 180) * h;
            if (idx === 0) texCtx.moveTo(x, y);
            else texCtx.lineTo(x, y);
          });
          texCtx.closePath();
        }
        texCtx.fill("evenodd");
        texCtx.stroke();
      }
    }
  }

  // Estado visual de territorios: Map<id, 'correct'|'hint'|'wrong'|'target'|'hover'>
  const territoryStates = new Map();
  let hoveredId = null;

  function redrawGlobeTexture() {
    const w = texCanvas.width;
    const h = texCanvas.height;
    texCtx.fillStyle = "#0b0e13";
    texCtx.fillRect(0, 0, w, h);

    const tempStates = new Map(territoryStates);
    if (hoveredId && !tempStates.has(hoveredId)) {
      tempStates.set(hoveredId, "hover");
    }

    drawPolygonListOnTexture(allCountryFeatures, tempStates, "#161d27", "#2b3648", 1.1);

    if (scopeSelect.value === "spain" || camState.distance < 165) {
      drawPolygonListOnTexture(spainProvinces, tempStates, "#1b2432", "#475569", 0.7);
    }

    globeTexture.needsUpdate = true;
  }

  function build3DBorders() {
    const worldMat = new THREE.LineBasicMaterial({ color: 0x3b475c, transparent: true, opacity: 0.7 });
    for (const c of allCountryFeatures) {
      for (const poly of c.geom.rings) {
        const pts = poly[0].map(([lon, lat]) => latLonToVector3(lat, lon, GLOBE_RADIUS + 0.15));
        bordersGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), worldMat));
      }
    }

    const spainMat = new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.85 });
    for (const p of spainProvinces) {
      for (const poly of p.geom.rings) {
        const pts = poly[0].map(([lon, lat]) => latLonToVector3(lat, lon, GLOBE_RADIUS + 0.22));
        spainBordersGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), spainMat));
      }
    }
  }

  build3DBorders();

  // --- Cámara orbital suave ---
  let camState = { lat: 40, lon: -3.7, distance: 245, targetLat: 40, targetLon: -3.7, targetDistance: 245 };
  let isDragging = false;
  let didDrag = false;
  let prevMouse = { x: 0, y: 0 };

  function flyTo(lat, lon, distance) {
    camState.targetLat = Math.max(-82, Math.min(82, lat));
    camState.targetLon = lon;
    camState.targetDistance = Math.max(115, Math.min(340, distance));
  }

  function flyToScope(scope) {
    const presets = {
      spain: { lat: 40.0, lon: -3.7, dist: 128 },
      Europe: { lat: 50.0, lon: 12.0, dist: 175 },
      "North America": { lat: 40.0, lon: -95.0, dist: 210 },
      "South America": { lat: -18.0, lon: -60.0, dist: 205 },
      Asia: { lat: 34.0, lon: 95.0, dist: 220 },
      Africa: { lat: 4.0, lon: 18.0, dist: 215 },
      Oceania: { lat: -25.0, lon: 140.0, dist: 210 },
      world: { lat: 25.0, lon: 10.0, dist: 265 },
    };
    const p = presets[scope] || presets.world;
    flyTo(p.lat, p.lon, p.dist);
  }

  function updateCamera() {
    const ease = 0.1;
    camState.lat += (camState.targetLat - camState.lat) * ease;
    let dLon = camState.targetLon - camState.lon;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    camState.lon += dLon * ease;
    camState.distance += (camState.targetDistance - camState.distance) * ease;

    camera.position.copy(latLonToVector3(camState.lat, camState.lon, camState.distance));
    camera.lookAt(0, 0, 0);
    spainBordersGroup.visible = scopeSelect.value === "spain" || camState.distance < 165;
  }

  // --- Arcos 3D y puntos para Pinpoint ---
  function clearOverlays() {
    while (overlayGroup.children.length > 0) {
      overlayGroup.remove(overlayGroup.children[0]);
    }
  }

  function drawPinpointArc(lat1, lon1, lat2, lon2) {
    clearOverlays();
    const p1 = latLonToVector3(lat1, lon1, GLOBE_RADIUS + 0.5);
    const p2 = latLonToVector3(lat2, lon2, GLOBE_RADIUS + 0.5);

    const dotGuess = new THREE.Mesh(
      new THREE.SphereGeometry(0.9, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x994d53 })
    );
    dotGuess.position.copy(p1);
    overlayGroup.add(dotGuess);

    const dotReal = new THREE.Mesh(
      new THREE.SphereGeometry(1.1, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0x4c8c64 })
    );
    dotReal.position.copy(p2);
    overlayGroup.add(dotReal);

    const mid = p1.clone().add(p2).multiplyScalar(0.5);
    const dist = p1.distanceTo(p2);
    mid.normalize().multiplyScalar(GLOBE_RADIUS + Math.min(35, dist * 0.28));
    const curve = new THREE.QuadraticBezierCurve3(p1, mid, p2);
    const arcGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(48));
    overlayGroup.add(new THREE.Line(arcGeo, new THREE.LineBasicMaterial({ color: 0xcbd5e1 })));
  }

  // --- Etiquetas contextuales ---
  function updateLabels() {
    labelsLayer.innerHTML = "";
    const w = container.clientWidth;
    const h = container.clientHeight;
    const camDir = camera.position.clone().normalize();
    const items = [];

    const isSpainView = scopeSelect.value === "spain" || camState.distance < 148;
    if (isSpainView) {
      for (const p of spainProvinces) {
        const st = territoryStates.get(p.id);
        const showName =
          modeSelect.value === "atlas" ||
          st === "correct" ||
          st === "hint" ||
          (session.active && session.mode === "conquest" && st === undefined && camState.distance < 126 && false);
        if (showName || st === "target") {
          items.push({
            name: st === "target" && session.mode === "typing" && !session.answered ? "?" : p.name,
            lat: p.lat,
            lon: p.lon,
            cls: st === "target" ? "geo-label is-target" : "geo-label is-province",
          });
        }
      }
    } else if (camState.distance < 215 && modeSelect.value !== "pinpoint") {
      for (const c of GEO_COUNTRIES) {
        const st = territoryStates.get(c.iso3);
        if (modeSelect.value === "atlas" || st === "correct" || st === "hint" || st === "target") {
          items.push({
            name: st === "target" && session.mode === "typing" && !session.answered ? "?" : c.name,
            lat: c.lat,
            lon: c.lon,
            cls: st === "target" ? "geo-label is-target" : "geo-label",
          });
        }
      }
    }

    for (const item of items) {
      const worldPos = latLonToVector3(item.lat, item.lon, GLOBE_RADIUS + 0.8);
      if (worldPos.clone().normalize().dot(camDir) < 0.25) continue;
      const proj = worldPos.project(camera);
      const x = (proj.x * 0.5 + 0.5) * w;
      const y = (-proj.y * 0.5 + 0.5) * h;
      if (x < 24 || x > w - 24 || y < 24 || y > h - 24) continue;

      const el = document.createElement("div");
      el.className = item.cls;
      el.textContent = item.name;
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      labelsLayer.appendChild(el);
    }
  }

  function animate() {
    requestAnimationFrame(animate);
    updateCamera();
    renderer.render(scene, camera);
    updateLabels();
  }

  // --- Sesión y modos de juego ---
  let session = {
    active: false,
    mode: "conquest",
    pool: [],
    questions: [],
    index: 0,
    score: 0,
    streak: 0,
    lives: 3,
    attemptsOnCurrent: 0,
    answered: false,
    startTime: 0,
    timerId: null,
  };

  function getActivePool(onlyMistakes = false) {
    const scope = scopeSelect.value;
    const level = levelSelect.value;
    let list = [];
    if (scope === "spain") {
      list = spainProvinces;
    } else {
      list = GEO_COUNTRIES.filter((c) => scope === "world" || c.continent === scope).map((c) => ({
        id: c.iso3,
        kind: "country",
        name: c.name,
        capital: c.capital,
        continent: c.continent,
        level: c.level,
        lat: c.lat,
        lon: c.lon,
      }));
    }
    if (onlyMistakes) {
      const mistakeSet = new Set(userStats.mistakes);
      const filtered = list.filter((x) => mistakeSet.has(x.id));
      if (filtered.length > 0) return filtered;
    }
    if (level !== "all" && modeSelect.value !== "survival") {
      list = list.filter((x) => x.level === Number(level));
    }
    return list;
  }

  function shuffle(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function stopTimer() {
    if (session.timerId) {
      clearInterval(session.timerId);
      session.timerId = null;
    }
  }

  function startTimer() {
    stopTimer();
    session.startTime = Date.now();
    session.timerId = setInterval(() => {
      const sec = Math.floor((Date.now() - session.startTime) / 1000);
      const m = String(Math.floor(sec / 60)).padStart(2, "0");
      const s = String(sec % 60).padStart(2, "0");
      timerVal.textContent = `${m}:${s}`;
    }, 500);
  }

  function updateHUD() {
    scoreVal.textContent = session.score;
    streakVal.textContent = session.streak;
    if (session.mode === "survival") {
      timerLabel.textContent = "Vidas";
      timerVal.textContent = "♥ ".repeat(Math.max(0, session.lives)).trim() || "0";
    } else {
      timerLabel.textContent = "Tiempo";
    }
    const total = session.questions.length;
    progressVal.textContent = total > 0 ? `${Math.min(session.index, total)} / ${total}` : "0 / 0";

    const recKey = `${modeSelect.value}_${scopeSelect.value}_${levelSelect.value}`;
    const rec = userStats.records[recKey];
    recordVal.textContent = rec ? rec : "—";
  }

  function startSession(onlyMistakes = false) {
    const mode = modeSelect.value;
    stopTimer();
    clearOverlays();
    territoryStates.clear();

    if (mode === "atlas") {
      session.active = false;
      questionPanel.style.display = "none";
      atlasPanel.style.display = "block";
      flyToScope(scopeSelect.value);
      redrawGlobeTexture();
      return;
    }

    questionPanel.style.display = "block";
    atlasPanel.style.display = "none";

    const pool = getActivePool(onlyMistakes);
    if (pool.length === 0) {
      questionText.textContent = "No hay territorios para esta combinación.";
      interactionArea.innerHTML = "";
      return;
    }

    const items = shuffle(pool);
    const questions = items.map((item, idx) => {
      if (mode === "survival") {
        // Alternar entre localizar en mapa y capitales tipo test
        const askCapital = idx % 2 === 1;
        if (askCapital) {
          const distractors = shuffle(pool.filter((x) => x.capital !== item.capital))
            .slice(0, 3)
            .map((x) => x.capital);
          return {
            item,
            qType: "choice",
            prompt: `¿Capital de ${item.name}?`,
            answer: item.capital,
            options: shuffle([item.capital, ...distractors]),
          };
        }
        return { item, qType: "map-click", prompt: `Localiza en el mapa: ${item.name}` };
      }
      if (mode === "conquest") {
        return { item, qType: "map-click", prompt: `Haz clic en: ${item.name}` };
      }
      if (mode === "typing") {
        const askCapital = item.kind === "country" && Math.random() > 0.45;
        return {
          item,
          qType: "typing",
          askCapital,
          prompt: askCapital
            ? `Escribe la capital del territorio iluminado (${item.name})`
            : `¿Qué territorio está iluminado en el globo?`,
          answer: askCapital ? item.capital : item.name,
        };
      }
      // pinpoint
      return {
        item,
        qType: "pinpoint",
        prompt: `Pincha lo más cerca posible de: ${item.capital !== "—" ? item.capital : item.name} (${item.name})`,
      };
    });

    session = {
      active: true,
      mode,
      pool,
      questions,
      index: 0,
      score: 0,
      streak: 0,
      lives: 3,
      attemptsOnCurrent: 0,
      answered: false,
      startTime: Date.now(),
      timerId: null,
    };

    if (mode !== "survival") startTimer();
    flyToScope(scopeSelect.value);
    updateHUD();
    renderCurrentQuestion();
  }

  function renderCurrentQuestion() {
    if (session.index >= session.questions.length) {
      finishSession(true);
      return;
    }
    if (session.mode === "survival" && session.lives <= 0) {
      finishSession(false);
      return;
    }

    const q = session.questions[session.index];
    session.answered = false;
    session.attemptsOnCurrent = 0;
    feedbackBox.style.display = "none";
    nextBtn.style.display = "none";
    clearOverlays();

    // Limpiar estados temporales 'target' o 'wrong'
    for (const [k, v] of territoryStates.entries()) {
      if (v === "target" || v === "wrong") territoryStates.delete(k);
    }

    const levelNames = { 1: "Básico", 2: "Intermedio", 3: "Avanzado" };
    qLevelBadge.textContent = `Nivel ${q.item.level} · ${levelNames[q.item.level]}`;
    qScopeBadge.textContent = q.item.continent;
    questionText.textContent = q.prompt;
    interactionArea.innerHTML = "";

    if (q.qType === "map-click") {
      const hint = document.createElement("p");
      hint.className = "atlas-hint";
      hint.textContent = "Haz clic directamente sobre el polígono del territorio en el globo.";
      interactionArea.appendChild(hint);
    } else if (q.qType === "pinpoint") {
      const hint = document.createElement("p");
      hint.className = "atlas-hint";
      hint.textContent = "Pincha en el punto exacto del globo (hasta 5.000 pts según distancia).";
      interactionArea.appendChild(hint);
    } else if (q.qType === "typing") {
      territoryStates.set(q.item.id, "target");
      flyTo(q.item.lat, q.item.lon, q.item.kind === "province" ? 128 : 175);

      const box = document.createElement("div");
      box.className = "typing-box";
      const input = document.createElement("input");
      input.type = "text";
      input.className = "typing-input";
      input.placeholder = "Escribe tu respuesta y pulsa Enter...";
      const actions = document.createElement("div");
      actions.className = "typing-actions";

      const checkBtn = document.createElement("button");
      checkBtn.className = "btn btn-primary";
      checkBtn.textContent = "Comprobar";

      const hintBtn = document.createElement("button");
      hintBtn.className = "btn btn-secondary";
      hintBtn.textContent = "Pista";

      const submitTyping = () => {
        if (session.answered) return;
        const val = normalizeText(input.value);
        if (!val) return;
        const expected = normalizeText(q.answer);
        if (val === expected || (expected.length > 4 && val.includes(expected))) {
          session.answered = true;
          session.score += session.attemptsOnCurrent === 0 ? 15 : 8;
          session.streak += 1;
          territoryStates.set(q.item.id, session.attemptsOnCurrent === 0 ? "correct" : "hint");
          recordOutcome(q.item.id, session.attemptsOnCurrent === 0);
          showFeedback(true, "Correcto", `${q.item.name} — Capital: ${q.item.capital}`);
          redrawGlobeTexture();
          updateHUD();
          setTimeout(() => {
            session.index += 1;
            renderCurrentQuestion();
          }, 650);
        } else {
          session.attemptsOnCurrent += 1;
          session.streak = 0;
          showFeedback(false, "No coincide, inténtalo de nuevo", "Usa «Pista» si te atascas.");
          updateHUD();
        }
      };

      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") submitTyping();
      });
      checkBtn.addEventListener("click", submitTyping);
      hintBtn.addEventListener("click", () => {
        session.attemptsOnCurrent += 1;
        const clean = q.answer;
        showFeedback(false, `Pista: empieza por «${clean[0]}» (${clean.length} letras)`, "");
      });

      actions.appendChild(checkBtn);
      actions.appendChild(hintBtn);
      box.appendChild(input);
      box.appendChild(actions);
      interactionArea.appendChild(box);
      setTimeout(() => input.focus(), 50);
    } else if (q.qType === "choice") {
      territoryStates.set(q.item.id, "target");
      flyTo(q.item.lat, q.item.lon, q.item.kind === "province" ? 128 : 185);
      const grid = document.createElement("div");
      grid.className = "options-grid";
      q.options.forEach((opt, i) => {
        const btn = document.createElement("button");
        btn.className = "option-btn";
        btn.textContent = `${i + 1}. ${opt}`;
        btn.dataset.value = opt;
        btn.addEventListener("click", () => handleChoice(opt, btn, q));
        grid.appendChild(btn);
      });
      interactionArea.appendChild(grid);
    }

    redrawGlobeTexture();
    updateHUD();
  }

  function handleChoice(selected, btn, q) {
    if (session.answered) return;
    session.answered = true;
    const isCorrect = selected === q.answer;
    interactionArea.querySelectorAll(".option-btn").forEach((b) => {
      b.disabled = true;
      if (b.dataset.value === q.answer) b.classList.add("correct");
    });
    if (!isCorrect) btn.classList.add("wrong");

    if (isCorrect) {
      session.score += 10 * q.item.level;
      session.streak += 1;
      territoryStates.set(q.item.id, "correct");
    } else {
      session.streak = 0;
      session.lives -= 1;
      territoryStates.set(q.item.id, "wrong");
    }
    recordOutcome(q.item.id, isCorrect);
    showFeedback(isCorrect, isCorrect ? "Correcto" : `Incorrecto — ${q.answer}`, `${q.item.name} · ${q.item.capital}`);
    redrawGlobeTexture();
    updateHUD();

    setTimeout(() => {
      session.index += 1;
      renderCurrentQuestion();
    }, isCorrect ? 650 : 1300);
  }

  function showFeedback(ok, title, detail) {
    feedbackBox.className = `feedback-box ${ok ? "is-correct" : "is-wrong"}`;
    feedbackText.textContent = title;
    feedbackDetail.textContent = detail;
    feedbackBox.style.display = "block";
  }

  function finishSession(completed) {
    stopTimer();
    session.active = false;
    interactionArea.innerHTML = "";
    nextBtn.style.display = "none";

    const elapsedSec = Math.floor((Date.now() - session.startTime) / 1000);
    const m = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
    const s = String(elapsedSec % 60).padStart(2, "0");

    if (completed && (session.mode === "conquest" || session.mode === "typing")) {
      const recKey = `${session.mode}_${scopeSelect.value}_${levelSelect.value}`;
      const timeStr = `${m}:${s}`;
      const prev = userStats.records[recKey];
      if (!prev || timeStr < prev) {
        userStats.records[recKey] = timeStr;
        saveStats();
      }
      questionText.textContent = `Mapa completado en ${timeStr} — ${session.score} puntos.`;
    } else {
      questionText.textContent = `Sesión finalizada — Puntuación: ${session.score} puntos.`;
    }
    updateHUD();
  }

  // --- Interacción con el Globo 3D ---
  const raycaster = new THREE.Raycaster();
  const mouseNDC = new THREE.Vector2();

  function getHitLatLon(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    mouseNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    mouseNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(mouseNDC, camera);
    const hits = raycaster.intersectObject(globeMesh, false);
    if (hits.length === 0) return null;
    return vector3ToLatLon(hits[0].point);
  }

  function pickTerritoryAt(lat, lon) {
    if (scopeSelect.value === "spain") {
      for (const p of spainProvinces) {
        if (pointInFeature(lon, lat, p.geom)) return p;
      }
      return null;
    }
    for (const c of allCountryFeatures) {
      if (pointInFeature(lon, lat, c.geom)) return c;
    }
    return null;
  }

  renderer.domElement.addEventListener("mousedown", (e) => {
    isDragging = true;
    didDrag = false;
    prevMouse = { x: e.clientX, y: e.clientY };
  });

  window.addEventListener("mouseup", () => {
    isDragging = false;
  });

  renderer.domElement.addEventListener("mousemove", (e) => {
    if (isDragging) {
      const dx = e.clientX - prevMouse.x;
      const dy = e.clientY - prevMouse.y;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) didDrag = true;
      const sensitivity = ((camState.distance - 100) / 180) * 0.35;
      camState.targetLon -= dx * sensitivity;
      camState.targetLat = Math.max(-82, Math.min(82, camState.targetLat + dy * sensitivity));
      prevMouse = { x: e.clientX, y: e.clientY };
      mapTooltip.style.display = "none";
      return;
    }

    const ll = getHitLatLon(e.clientX, e.clientY);
    if (!ll) {
      mapTooltip.style.display = "none";
      return;
    }
    const t = pickTerritoryAt(ll.lat, ll.lon);
    const newHover = t ? t.id : null;
    if (newHover !== hoveredId) {
      hoveredId = newHover;
      redrawGlobeTexture();
    }

    if (t && (modeSelect.value === "atlas" || !session.active || territoryStates.get(t.id) === "correct")) {
      const rect = container.getBoundingClientRect();
      mapTooltip.textContent = t.capital && t.capital !== "—" ? `${t.name} (${t.capital})` : t.name;
      mapTooltip.style.left = `${e.clientX - rect.left + 12}px`;
      mapTooltip.style.top = `${e.clientY - rect.top + 12}px`;
      mapTooltip.style.display = "block";
    } else {
      mapTooltip.style.display = "none";
    }
  });

  renderer.domElement.addEventListener("click", (e) => {
    if (didDrag) return;
    const ll = getHitLatLon(e.clientX, e.clientY);
    if (!ll) return;

    if (modeSelect.value === "atlas") {
      const t = pickTerritoryAt(ll.lat, ll.lon);
      if (t) showAtlasInfo(t);
      return;
    }

    if (!session.active || session.answered) return;
    const q = session.questions[session.index];

    if (q.qType === "pinpoint") {
      session.answered = true;
      const distKm = Math.round(haversineKm(ll.lat, ll.lon, q.item.lat, q.item.lon));
      const maxScale = q.item.kind === "province" ? 600 : 3500;
      const pts = Math.max(0, Math.round(5000 * Math.exp(-distKm / (maxScale / 3))));
      session.score += pts;
      const isGood = distKm < (q.item.kind === "province" ? 110 : 450);
      session.streak = isGood ? session.streak + 1 : 0;
      recordOutcome(q.item.id, isGood);
      drawPinpointArc(ll.lat, ll.lon, q.item.lat, q.item.lon);
      showFeedback(isGood, `A ${distKm.toLocaleString()} km · +${pts} pts`, `${q.item.name} (${q.item.capital})`);
      updateHUD();
      nextBtn.style.display = "block";
      nextBtn.onclick = () => {
        session.index += 1;
        renderCurrentQuestion();
      };
      return;
    }

    if (q.qType === "map-click") {
      const clicked = pickTerritoryAt(ll.lat, ll.lon);
      if (!clicked) return;

      if (clicked.id === q.item.id) {
        session.answered = true;
        const firstTry = session.attemptsOnCurrent === 0;
        session.score += firstTry ? 20 * q.item.level : 8;
        if (firstTry) session.streak += 1;
        territoryStates.set(q.item.id, firstTry ? "correct" : "hint");
        recordOutcome(q.item.id, firstTry);
        showFeedback(true, "Correcto", `${q.item.name} — Capital: ${q.item.capital}`);
        redrawGlobeTexture();
        updateHUD();
        setTimeout(() => {
          session.index += 1;
          renderCurrentQuestion();
        }, 420);
      } else {
        session.attemptsOnCurrent += 1;
        session.streak = 0;
        if (session.mode === "survival") {
          session.lives -= 1;
          session.answered = true;
          territoryStates.set(q.item.id, "wrong");
          recordOutcome(q.item.id, false);
          showFeedback(false, `Has clicado en ${clicked.name}`, `El objetivo era ${q.item.name}`);
          redrawGlobeTexture();
          updateHUD();
          setTimeout(() => {
            session.index += 1;
            renderCurrentQuestion();
          }, 1200);
        } else {
          const msg = `Has clicado en ${clicked.name}`;
          if (session.attemptsOnCurrent >= 2) {
            territoryStates.set(q.item.id, "hint");
            redrawGlobeTexture();
            showFeedback(false, msg, `Te lo marcamos en ámbar: haz clic en ${q.item.name}`);
          } else {
            showFeedback(false, msg, "Sigue buscando...");
          }
          updateHUD();
        }
      }
    }
  });

  // Atajos de teclado 1-4 en modo Supervivencia (test)
  window.addEventListener("keydown", (e) => {
    if (!session.active || session.answered) return;
    if (["1", "2", "3", "4"].includes(e.key)) {
      const btns = interactionArea.querySelectorAll(".option-btn");
      const idx = Number(e.key) - 1;
      if (btns[idx]) btns[idx].click();
    }
  });

  renderer.domElement.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 14 : -14;
      camState.targetDistance = Math.max(115, Math.min(340, camState.targetDistance + delta));
    },
    { passive: false }
  );

  document.getElementById("zoom-in-btn").addEventListener("click", () => {
    camState.targetDistance = Math.max(115, camState.targetDistance - 24);
  });
  document.getElementById("zoom-out-btn").addEventListener("click", () => {
    camState.targetDistance = Math.min(340, camState.targetDistance + 24);
  });
  document.getElementById("zoom-reset-btn").addEventListener("click", () => {
    flyToScope(scopeSelect.value);
  });

  function showAtlasInfo(t) {
    document.getElementById("atlas-hint").style.display = "none";
    document.getElementById("atlas-info").style.display = "block";
    document.getElementById("atlas-name").textContent = t.name;
    document.getElementById("atlas-capital").textContent = t.capital || "—";
    document.getElementById("atlas-region").textContent = t.continent;
    document.getElementById("atlas-level").textContent = `Nivel ${t.level}`;

    const m = userStats.mastery[t.id];
    const masteryText = m ? `${m.ok} aciertos / ${m.fail} fallos` : "Sin intentos aún";
    document.getElementById("atlas-mastery").textContent = masteryText;

    for (const [k, v] of territoryStates.entries()) {
      if (v === "target") territoryStates.delete(k);
    }
    territoryStates.set(t.id, "target");
    redrawGlobeTexture();
  }

  // Eventos de UI
  modeSelect.addEventListener("change", () => {
    levelWrap.style.display = modeSelect.value === "survival" ? "none" : "flex";
    if (modeSelect.value === "atlas") startSession(false);
    updateHUD();
  });

  scopeSelect.addEventListener("change", () => {
    flyToScope(scopeSelect.value);
    redrawGlobeTexture();
    updateHUD();
  });

  startBtn.addEventListener("click", () => startSession(false));
  reviewBtn.addEventListener("click", () => startSession(true));

  window.addEventListener("resize", () => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
  });

  // Inicialización
  updateReviewButton();
  updateHUD();
  flyToScope(scopeSelect.value);
  redrawGlobeTexture();
  animate();
})();
