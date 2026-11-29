// TM2 Valmet DNA Operatör Simülatörü Çekirdek Mantığı (V8 — Ayrı Dry/Wet End Hood Sıcaklık Kontrolleri)

const COORD_STORAGE_KEY = "tm2_dna_saved_coords_v2";

let state = {};
let activeScreenId = "shower_water";
let editorMode = false;
let currentTargetNode = null;

function applySavedCoordinates(nodesMap) {
  try {
    const raw = localStorage.getItem(COORD_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    Object.keys(saved).forEach(id => {
      if (nodesMap[id]) {
        nodesMap[id].x = saved[id].x;
        nodesMap[id].y = saved[id].y;
      }
    });
  } catch (e) {
    console.warn("Koordinat okuma hatası:", e);
  }
}

function saveCoordinatesToBrowser() {
  try {
    const coords = {};
    Object.values(state.nodes).forEach(n => {
      coords[n.id] = { x: n.x, y: n.y };
    });
    localStorage.setItem(COORD_STORAGE_KEY, JSON.stringify(coords));
  } catch (e) {
    console.warn("Koordinat kaydetme hatası:", e);
  }
}

function initState() {
  const nodesMap = {};
  INITIAL_NODES.forEach(n => {
    nodesMap[n.id] = JSON.parse(JSON.stringify(n));
  });
  applySavedCoordinates(nodesMap);

  state = {
    currentStep: 1,
    yankeeSpeed: 120,
    wireSpeed: 0,
    headboxPress: 0,
    jwRatio: 0.000,
    stockFlow: 0,
    dryTemp: 0,
    dryTempSet: false,
    wetTemp: 0,
    wetTempSet: false,
    vacuumRunning: false,
    showersReady: false,
    coatingRunning: false,
    pressClosed: false,
    pressLoaded: false,
    screensRunning: false,
    dilutionRunning: false,
    headboxFilled: false,
    headboxAuto: false,
    utmRunning: false,
    stockOn: false,
    hoodReady: false,
    reelReady: false,
    paperThreaded: false,
    nodes: nodesMap
  };
  activeScreenId = "shower_water";
  logEvent("Simülasyon başlatıldı. Yankee 1-2 çalışıyor (120 m/dk), keçe grubu duruyor.", "ok");
}

function logEvent(msg, type = "") {
  const logEl = document.getElementById("event-log");
  const li = document.createElement("li");
  const now = new Date().toLocaleTimeString("tr-TR", { hour12: false });
  li.textContent = `[${now}] ${msg}`;
  if (type === "err") li.classList.add("log-err");
  if (type === "ok") li.classList.add("log-ok");
  logEl.prepend(li);
}

function showInterlockError(msg) {
  const box = document.getElementById("interlock-alert");
  document.getElementById("interlock-alert-msg").textContent = msg;
  box.classList.remove("hidden");
  logEvent("KİLİT ENGELİ: " + msg, "err");
}

function hideInterlockError() {
  document.getElementById("interlock-alert").classList.add("hidden");
}

function updateTelemetry() {
  document.getElementById("tele-yankee-speed").textContent = `${state.yankeeSpeed} m/min`;
  document.getElementById("tele-wire-speed").textContent = `${state.wireSpeed} m/min`;
  document.getElementById("tele-hbx-press").textContent = `${state.headboxPress} kPa`;
  document.getElementById("tele-jw-ratio").textContent = state.jwRatio.toFixed(3);
  document.getElementById("tele-stock-flow").textContent = `${state.stockFlow} l/min`;

  const prodEl = document.getElementById("tele-prod-status");
  if (state.paperThreaded) {
    prodEl.textContent = "RUN / ÜRETİMDE";
    prodEl.className = "tele-val status-running";
  } else {
    prodEl.textContent = `ADIM ${state.currentStep}/${STEPS.length}`;
    prodEl.className = "tele-val status-stopped";
  }

  const hpOn = state.nodes.hp_sealing_pump.state.endsWith("run");
  const hpPill = document.getElementById("pill-hp-water");
  hpPill.textContent = hpOn ? "HP Sealing Water: ÇALIŞIYOR" : "HP Sealing Water: KAPALI";
  hpPill.className = hpOn ? "pill pill-green" : "pill pill-warn";

  const utmPill = document.getElementById("pill-utm-status");
  utmPill.textContent = state.utmRunning ? "UTM: ÇALIŞIYOR" : "UTM: DURUYOR";
  utmPill.className = state.utmRunning ? "pill pill-green" : "pill pill-warn";

  const tailWaterOn = state.nodes.sw_fresh.state.endsWith("run");
  const tailPill = document.getElementById("pill-tail-water");
  tailPill.textContent = tailWaterOn
    ? `Tail Cutter Pompası (${state.nodes.sw_fresh.mode}): ÇALIŞIYOR`
    : `Tail Cutter Pompası (${state.nodes.sw_fresh.mode}): KAPALI`;
  tailPill.className = tailWaterOn ? "pill pill-green" : "pill pill-warn";
}

function evaluateProgress() {
  const s = state.nodes;
  state.showersReady =
    s.osc_wire_needle.state.endsWith("run") &&
    s.osc_wire_fan.state.endsWith("run") &&
    s.osc_coating.state.endsWith("run") &&
    s.sw_3500.state.endsWith("run") &&
    s.cww_200.state.endsWith("run") &&
    s.cww_2800.state.endsWith("run") &&
    s.scww_350.state.endsWith("run");

  state.hoodReady = state.dryTempSet && state.wetTempSet && s.hood_wet_close.active && s.hood_dry_close.active;
  state.reelReady = s.reel_drum_m6.speedMode === "Run" && s.reel_spool_m7.state.endsWith("run");

  while (state.currentStep <= STEPS.length) {
    const stepObj = STEPS[state.currentStep - 1];
    if (stepObj.checkDone(state)) {
      logEvent(`Adım ${state.currentStep} tamamlandı: ${stepObj.title}`, "ok");
      state.currentStep++;
      hideInterlockError();
    } else {
      break;
    }
  }

  renderTabs();
  renderMissionPanel();
  renderPipeAnimations();
  renderHotspots();
  updateTelemetry();
}

function renderTabs() {
  const container = document.getElementById("screen-tabs");
  container.innerHTML = "";
  const currentStepObj = STEPS[Math.min(state.currentStep - 1, STEPS.length - 1)];

  SCREENS.forEach(scr => {
    const btn = document.createElement("button");
    btn.className = "tab-btn";
    if (scr.id === activeScreenId) btn.classList.add("active");
    if (currentStepObj && scr.id === currentStepObj.screen) btn.classList.add("target-screen");
    btn.textContent = `${scr.code} ${scr.name}`;
    btn.onclick = () => {
      activeScreenId = scr.id;
      renderTabs();
      renderPipeAnimations();
      renderHotspots();
    };
    container.appendChild(btn);
  });
}

function renderMissionPanel() {
  const stepIdx = Math.min(state.currentStep - 1, STEPS.length - 1);
  const stepObj = STEPS[stepIdx];
  const coachOn = document.getElementById("chk-coach-mode").checked;

  if (state.currentStep > STEPS.length) {
    document.getElementById("step-counter").textContent = "TAMAMLANDI";
    document.getElementById("mission-title").textContent = "Tebrikler! Kağıt Bağlandı ve Makine Üretimde";
    document.getElementById("mission-desc").textContent = "Tüm kilit (interlock) şartlarını doğru sırayla geçerek TM2 makinesini başarıyla devreye aldınız.";
    document.getElementById("mission-hint-box").classList.add("hidden");
  } else {
    document.getElementById("step-counter").textContent = `ADIM ${state.currentStep} / ${STEPS.length}`;
    document.getElementById("mission-title").textContent = stepObj.title;
    document.getElementById("mission-desc").textContent = stepObj.desc;
    document.getElementById("mission-target-text").textContent = stepObj.targetText;
    document.getElementById("mission-hint-box").classList.toggle("hidden", !coachOn);
  }

  const listEl = document.getElementById("step-list");
  listEl.innerHTML = "";
  STEPS.forEach(st => {
    const li = document.createElement("li");
    li.textContent = `${st.id}. ${st.title}`;
    if (st.id < state.currentStep) li.classList.add("done");
    if (st.id === state.currentStep) li.classList.add("current");
    li.onclick = () => {
      state.currentStep = st.id;
      activeScreenId = st.screen;
      hideInterlockError();
      renderTabs();
      renderMissionPanel();
      renderPipeAnimations();
      renderHotspots();
    };
    listEl.appendChild(li);
  });
}

function renderPipeAnimations() {
  const svg = document.getElementById("pipe-overlay");
  svg.innerHTML = "";

  PIPE_LINES.filter(p => p.screen === activeScreenId).forEach(pipe => {
    const isRunning = pipe.activeWhen(state);

    const baseLine = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    baseLine.setAttribute("points", pipe.points);
    baseLine.setAttribute("class", "pipe-base");
    svg.appendChild(baseLine);

    if (isRunning) {
      const flowLine = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      flowLine.setAttribute("points", pipe.points);
      flowLine.setAttribute("class", `pipe-flow ${pipe.kind}`);
      svg.appendChild(flowLine);
    }
  });
}

function renderHotspots() {
  const scr = SCREENS.find(s => s.id === activeScreenId);
  document.getElementById("active-screen-subtitle").textContent = `${scr.code} — ${scr.name}`;

  const imgEl = document.getElementById("dcs-bg-image");
  const fallbackEl = document.getElementById("dcs-fallback-grid");
  imgEl.style.display = "block";
  fallbackEl.style.display = "none";
  imgEl.src = scr.image;
  imgEl.onerror = () => {
    imgEl.style.display = "none";
    fallbackEl.style.display = "flex";
    fallbackEl.innerHTML = `<h3>${scr.code} — ${scr.name}</h3><p>Görsel bulunamadı: <code>${scr.image}</code></p>`;
  };

  const layer = document.getElementById("hotspot-layer");
  layer.innerHTML = "";
  const coachOn = document.getElementById("chk-coach-mode").checked;
  const currentStepObj = STEPS[Math.min(state.currentStep - 1, STEPS.length - 1)];

  const slaveIds = ["yankee_m5", "lead_roll_m2", "forming_roll_m1"];

  Object.values(state.nodes)
    .filter(n => n.screen === activeScreenId)
    .forEach(node => {
      const isSlave = slaveIds.includes(node.id) || node.clickable === false;

      const el = document.createElement("div");
      el.className = "dna-node";
      el.style.left = node.x + "%";
      el.style.top = node.y + "%";

      if (isSlave && !editorMode) {
        el.style.cursor = "default";
      }

      if (coachOn && currentStepObj && currentStepObj.screen === activeScreenId && !isSlave) {
        el.classList.add("pulse-target");
      }

      if (node.type === "motor") {
        const circle = document.createElement("div");
        circle.className = `dna-circle state-${node.state}`;
        circle.textContent = node.state === "fault" ? "X" : "M";
        el.appendChild(circle);

        if (node.state === "auto-run" || node.state === "man-run") {
          const arrows = document.createElement("span");
          arrows.className = "run-arrows";
          arrows.textContent = ">>";
          el.appendChild(arrows);
        }
      } else if (node.type === "speedbox") {
        const sbox = document.createElement("div");
        sbox.className = "dna-speed-box";
        sbox.textContent = `${state.yankeeSpeed} m/min`;
        el.appendChild(sbox);
      } else {
        const box = document.createElement("div");
        box.className = "dna-btn-box" + (node.active ? " active-green" : "");
        if (node.indicator) {
          const ind = document.createElement("span");
          ind.className = `ind-square ind-${node.indicator}`;
          box.appendChild(ind);
        }
        const txt = document.createElement("span");
        txt.textContent = node.label;
        box.appendChild(txt);
        el.appendChild(box);
      }

      const tag = document.createElement("span");
      tag.className = "node-tag";
      tag.textContent = node.label;
      el.appendChild(tag);

      el.onmousedown = (e) => {
        if (!editorMode) return;
        e.preventDefault();
        const rect = document.getElementById("dcs-viewport").getBoundingClientRect();
        const onMove = (ev) => {
          const nx = Math.max(2, Math.min(98, ((ev.clientX - rect.left) / rect.width) * 100));
          const ny = Math.max(2, Math.min(98, ((ev.clientY - rect.top) / rect.height) * 100));
          node.x = Math.round(nx * 10) / 10;
          node.y = Math.round(ny * 10) / 10;
          el.style.left = node.x + "%";
          el.style.top = node.y + "%";
        };
        const onUp = () => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
          saveCoordinatesToBrowser();
          logEvent(`${node.label} konumu tarayıcıya kaydedildi (${node.x}%, ${node.y}%).`, "ok");
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      };

      el.onclick = () => {
        if (editorMode) return;
        if (isSlave) {
          return showInterlockError(`${node.label} bağımlı (Slave) motordur; buradan hiçbir komut verilemez veya manuele alınamaz! Komutu Master sürücüden verin.`);
        }
        openFaceplate(node);
      };

      layer.appendChild(el);
    });
}

function openFaceplate(node) {
  if (["yankee_m5", "lead_roll_m2", "forming_roll_m1"].includes(node.id) || node.clickable === false) {
    return;
  }

  currentTargetNode = node;
  const modal = document.getElementById("faceplate-modal");
  document.getElementById("fp-title").textContent = node.label;
  document.getElementById("fp-state-text").textContent = node.state
    ? node.state.toUpperCase()
    : (node.type === "speedbox" ? `${state.yankeeSpeed} m/min` : (node.active ? "AKTİF" : "PASİF"));
  document.getElementById("fp-mode-text").textContent = node.mode || "DCS Kontrol";

  const dyn = document.getElementById("fp-dynamic-controls");
  const btns = document.getElementById("fp-buttons");
  dyn.innerHTML = "";
  btns.innerHTML = "";

  if (node.id === "qcs_yankee_speed") {
    dyn.innerHTML = `
      <div class="fp-input-group">
        <label>Yankee Hız Referansı (m/dk):</label>
        <select id="inp-speed">
          <option value="120" ${state.yankeeSpeed===120?"selected":""}>120 m/dk (Senkron Başlangıç)</option>
          <option value="700" ${state.yankeeSpeed===700?"selected":""}>700 m/dk (Pres & Duş Hızı)</option>
          <option value="900" ${state.yankeeSpeed===900?"selected":""}>900 m/dk (Elek Devreye Alma)</option>
          <option value="1100" ${state.yankeeSpeed===1100?"selected":""}>1100 m/dk (Hamur & Kağıt Bağlama)</option>
          <option value="2000" ${state.yankeeSpeed===2000?"selected":""}>2000 m/dk (Tam Üretim Hızı)</option>
        </select>
      </div>`;
    addFpBtn("Hızı Uygula", true, () => {
      const val = parseInt(document.getElementById("inp-speed").value, 10);
      if (val >= 700 && !state.vacuumRunning) {
        return showInterlockError("Turbo Vakum sistemi devreye alınmadan makine 600–700 m/dk üzerine hızlandırılamaz!");
      }
      if (val >= 900 && !state.pressLoaded) {
        return showInterlockError("Suction Press Roll yüklenmeden (Load) makine 700 m/dk üzerine çıkarılamaz!");
      }
      state.yankeeSpeed = val;
      if (state.nodes.suction_press_m3.speedMode === "Run" || state.nodes.suction_press_m3.speedMode === "Start") {
        state.wireSpeed = val;
      }
      if (state.headboxAuto) {
        state.headboxPress = Math.round(val * 0.467);
        state.jwRatio = 0.970;
      }
      logEvent(`Yankee hız referansı ${val} m/dk yapıldı (Run modundaki gruba iletildi).`);
      closeFaceplate();
      evaluateProgress();
    });
  } else if (node.id === "qcs_stock_flow") {
    dyn.innerHTML = `
      <div class="fp-input-group">
        <label>SW & HW Stock Flow (Mod: L — l/min):</label>
        <select id="inp-flow">
          <option value="1000">1000 l/min (İlk Hamur Akışı)</option>
          <option value="1200">1200 l/min (Kağıt Oluşumu Başlangıcı)</option>
          <option value="1350" selected>1350 l/min (İdeal Kağıt Bağlama Debisi)</option>
        </select>
      </div>`;
    addFpBtn("Debiyi Uygula (L Modu)", true, () => {
      if (!state.stockOn) {
        return showInterlockError("Önce Shortcuts -> Stock ON ile hamuru açmalısınız!");
      }
      state.stockFlow = parseInt(document.getElementById("inp-flow").value, 10);
      node.active = true;
      logEvent(`SW/HW Stock Flow 'L' modunda ${state.stockFlow} l/min olarak ayarlandı.`);
      closeFaceplate();
      evaluateProgress();
    });
  } else if (node.id === "hood_dry_temp") {
    dyn.innerHTML = `
      <div class="fp-input-group">
        <label>Dry End (Kuru Kısım) Sıcaklığı (°C):</label>
        <select id="inp-dry-temp">
          <option value="275" selected>275 °C (Başlangıç Kurutma)</option>
          <option value="300">300 °C (Başlangıç Kurutma)</option>
          <option value="450">450 °C (Tam Üretim Sıcaklığı)</option>
        </select>
      </div>`;
    addFpBtn("Dry End Sıcaklığını Uygula", true, () => {
      const tempVal = parseInt(document.getElementById("inp-dry-temp").value, 10);
      state.dryTemp = tempVal;
      state.dryTempSet = true;
      node.active = true;
      node.label = `Dry End Sıcaklığı: ${tempVal}°C`;
      logEvent(`Dry End (Kuru Kısım) sıcaklığı ${tempVal}°C olarak ayarlandı.`);
      closeFaceplate();
      evaluateProgress();
    });
  } else if (node.id === "hood_wet_temp") {
    dyn.innerHTML = `
      <div class="fp-input-group">
        <label>Wet End (Yaş Kısım) Sıcaklığı (°C):</label>
        <select id="inp-wet-temp">
          <option value="275" selected>275 °C (Başlangıç Kurutma)</option>
          <option value="300">300 °C (Başlangıç Kurutma)</option>
          <option value="450">450 °C (Tam Üretim Sıcaklığı)</option>
        </select>
      </div>`;
    addFpBtn("Wet End Sıcaklığını Uygula", true, () => {
      const tempVal = parseInt(document.getElementById("inp-wet-temp").value, 10);
      state.wetTemp = tempVal;
      state.wetTempSet = true;
      node.active = true;
      node.label = `Wet End Sıcaklığı: ${tempVal}°C`;
      logEvent(`Wet End (Yaş Kısım) sıcaklığı ${tempVal}°C olarak ayarlandı.`);
      closeFaceplate();
      evaluateProgress();
    });
  } else if (node.id === "yankee_m4") {
    ["Start", "Stop", "Crawl"].forEach(opt => {
      addFpBtn(opt, opt === "Start" || opt === "Crawl", () => handleDriveCommand(node, opt));
    });
  } else if (node.id === "suction_press_m3") {
    ["Crawl", "Run", "Start", "Stop"].forEach(opt => {
      addFpBtn(opt, opt === "Crawl" || opt === "Run", () => handleDriveCommand(node, opt));
    });
  } else if (node.id === "reel_drum_m6") {
    ["Crawl", "Run", "Stop"].forEach(opt => {
      addFpBtn(opt, opt === "Crawl" || opt === "Run", () => handleDriveCommand(node, opt));
    });
  } else {
    if (node.state === "fault") {
      addFpBtn("Fault Reset (Arıza Kaldır)", true, () => {
        node.state = "man-stop";
        node.mode = "Manual";
        logEvent(`${node.label} arızası (Fault) temizlendi (Manual hazır konumda).`);
        closeFaceplate();
        evaluateProgress();
      });
    }
    if (node.type === "motor") {
      addFpBtn("Auto Mod (Yeşil)", false, () => {
        node.mode = "Auto";
        if (node.state === "man-run" || node.state === "auto-run") {
          node.state = "auto-run";
          logEvent(`${node.label} Auto (Yeşil) moduna alındı — çalışmaya devam ediyor.`);
        } else {
          node.state = "auto-stop";
          logEvent(`${node.label} Auto (Yeşil) moduna alındı.`);
        }
        closeFaceplate();
        evaluateProgress();
      });
      addFpBtn("Manual Mod (Mavi)", false, () => {
        node.mode = "Manual";
        if (node.state === "auto-run" || node.state === "man-run") {
          node.state = "man-run";
          logEvent(`${node.label} Manual (Mavi) moduna alındı — artık elle Stop verilebilir.`);
        } else {
          node.state = "man-stop";
          logEvent(`${node.label} Manual (Mavi) moduna alındı — artık elle Start verilebilir.`);
        }
        closeFaceplate();
        evaluateProgress();
      });
      addFpBtn("Start", true, () => handleGenericStart(node));

      if (node.id !== "dil_motor") {
        addFpBtn("Stop", false, () => handleGenericStop(node));
      }
    } else {
      addFpBtn("Çalıştır / Geri Al", true, () => handleButtonAction(node));
    }
  }

  modal.classList.remove("hidden");
}

function addFpBtn(text, isPrimary, onClick) {
  const btn = document.createElement("button");
  btn.textContent = text;
  if (isPrimary) btn.classList.add("btn-primary-fp");
  btn.onclick = onClick;
  document.getElementById("fp-buttons").appendChild(btn);
}

function closeFaceplate() {
  document.getElementById("faceplate-modal").classList.add("hidden");
}

function handleGenericStop(node) {
  if (node.mode === "Auto" && !node.isMasterDrive) {
    closeFaceplate();
    return showInterlockError("Motor Otomatik (Yeşil) modda! Durdurmak için önce 'Manual Mod (Mavi)' seçip maviye çevirmeli, ardından Stop vermelisiniz.");
  }

  if (node.id === "dil_motor") {
    closeFaceplate();
    return showInterlockError("Dilution pompasına doğrudan veya dolaylı olarak STOP verilemez!");
  }
  if (node.id === "scww_350" && state.wireSpeed > 0) {
    closeFaceplate();
    return showInterlockError("Keçe/elek grubu dönerken Press Çıta Yağlama suyu (SCWW 350 kPa) geriye dönük kapatılamaz!");
  }
  if (node.id === "osc_wire_needle" && state.nodes.sw_3500.state.endsWith("run")) {
    closeFaceplate();
    return showInterlockError("SCWW 3500 kPa duşu çalışırken Wire Needle osilasyonu durdurulamaz!");
  }
  if (node.id === "osc_wire_fan" && state.nodes.cww_2800.state.endsWith("run")) {
    closeFaceplate();
    return showInterlockError("CWW 2800 kPa duşu çalışırken Wire Fan osilasyonu durdurulamaz!");
  }
  if (node.id === "osc_felt_needle" && state.nodes.scww_2000.state.endsWith("run")) {
    closeFaceplate();
    return showInterlockError("SCWW 2000 kPa duşu çalışırken Felt Needle osilasyonu durdurulamaz!");
  }
  if ((node.id === "sw_3500" || node.id === "cww_200" || node.id === "cww_2800") && (state.coatingRunning || state.pressLoaded)) {
    closeFaceplate();
    return showInterlockError("Coating veya Pres aktifken ana duş suları geriye dönük kapatılamaz!");
  }
  if (node.id === "hp_sealing_pump" && state.screensRunning) {
    closeFaceplate();
    return showInterlockError("Approach Screens çalışırken HP Sealing Water geriye dönük kapatılamaz!");
  }
  if ((node.id === "sw_prim_screen" || node.id === "hw_prim_screen" || node.id === "dil_screen") && (state.dilutionRunning || state.headboxFilled)) {
    closeFaceplate();
    return showInterlockError("Dilution Control veya Headbox devredeyken Approach Screens durdurulamaz!");
  }
  if ((node.id === "fan_pump_y" || node.id === "fan_pump_h") && state.headboxAuto) {
    closeFaceplate();
    return showInterlockError("Headbox AUTO devredeyken Fan Pompaları durdurulamaz!");
  }
  if (node.id === "sw_fresh" && state.paperThreaded) {
    closeFaceplate();
    return showInterlockError("Kağıt üretimdeyken Tail Cutter suyu kapatılamaz!");
  }

  node.state = "man-stop";
  logEvent(`${node.label} durduruldu.`);
  closeFaceplate();
  evaluateProgress();
}

function handleDriveCommand(node, cmd) {
  if (node.id === "yankee_m4") {
    if (cmd === "Stop" && (state.wireSpeed > 0 || state.pressLoaded)) {
      closeFaceplate();
      return showInterlockError("Keçe grubu dönerken veya pres basılıyken Yankee durdurulamaz!");
    }
    const running = cmd === "Start" || cmd === "Crawl";
    const st = running ? "auto-run" : "auto-stop";
    node.speedMode = cmd;
    node.state = st;
    state.nodes.yankee_m5.state = st;
    state.nodes.yankee_m5.speedMode = cmd;
    if (cmd === "Stop") {
      state.yankeeSpeed = 0;
    } else if (cmd === "Crawl") {
      state.yankeeSpeed = 30;
    } else if (cmd === "Start" && state.yankeeSpeed < 120) {
      state.yankeeSpeed = 120;
    }
    logEvent(`Yankee 1 '${cmd}' komutunu aldı -> Yankee 2 birlikte hareket etti.`);
  } else if (node.id === "suction_press_m3") {
    if (node.speedMode === "Run" && (cmd === "Crawl" || cmd === "Stop")) {
      closeFaceplate();
      return showInterlockError("Keçe/elek grubu RUN modunda şartları sağladıktan sonra geriye dönük Crawl veya Stop komutu verilemez!");
    }

    const sitaOk = state.nodes.scww_350.state.endsWith("run");
    if ((cmd === "Crawl" || cmd === "Run" || cmd === "Start") && !sitaOk) {
      closeFaceplate();
      return showInterlockError("Press çıta yağlama suyu (SCWW 350 kPa) kapalı! Su açılmadan keçe grubu döndürülemez.");
    }
    if ((cmd === "Run" || cmd === "Start") && node.speedMode !== "Crawl" && state.wireSpeed === 0) {
      closeFaceplate();
      return showInterlockError("Önce Suction Press Roll'u 'Crawl' modunda döndürüp kontrol etmelisiniz!");
    }

    const effectiveMode = cmd === "Start" ? "Run" : cmd;
    node.speedMode = effectiveMode;
    const running = effectiveMode === "Crawl" || effectiveMode === "Run";
    const st = running ? "auto-run" : "auto-stop";
    node.state = st;
    state.nodes.lead_roll_m2.state = st;
    state.nodes.forming_roll_m1.state = st;
    state.wireSpeed = effectiveMode === "Run" ? state.yankeeSpeed : (effectiveMode === "Crawl" ? 30 : 0);
    logEvent(`Suction Press Roll '${cmd}' komutunu aldı -> Lead Roll ve Forming Roll birlikte hareket etti (${state.wireSpeed} m/dk).`);
  } else if (node.id === "reel_drum_m6") {
    if (node.speedMode === "Run" && cmd !== "Run") {
      closeFaceplate();
      return showInterlockError("Reel Drum RUN moduna geçtikten sonra geriye dönük Crawl/Stop verilemez!");
    }
    if (cmd === "Run" && node.speedMode !== "Crawl") {
      closeFaceplate();
      return showInterlockError("Mal sarıcıyı (Reel Drum) önce 'Crawl' ile döndürüp ardından 'Run' moduna almalısınız!");
    }
    node.speedMode = cmd;
    node.state = (cmd === "Crawl" || cmd === "Run") ? "auto-run" : "auto-stop";
    logEvent(`Reel Drum (M6) '${cmd}' moduna geçti.`);
  }
  closeFaceplate();
  evaluateProgress();
}

function handleGenericStart(node) {
  if (node.mode === "Auto" && !node.isMasterDrive) {
    closeFaceplate();
    return showInterlockError("Motor Otomatik (Yeşil) modda! Elle Start vermek için önce 'Manual Mod (Mavi)' seçip motoru maviye çevirmelisiniz.");
  }

  if (node.id.startsWith("osc_")) {
    if (node.state === "fault") {
      closeFaceplate();
      return showInterlockError(`${node.label} üzerinde Fault arızası var!`);
    }
    node.state = "man-run";
    logEvent(`${node.label} manuel (mavi) modda çalıştırıldı.`);
    closeFaceplate();
    evaluateProgress();
    return;
  }

  if (node.id === "sw_fresh") {
    if (!state.stockOn) {
      closeFaceplate();
      return showInterlockError("Tail Cutter pompası (Fresh Water) Stock ON ile hamur alınmadan kesinlikle devreye giremez!");
    }
    node.state = "man-run";
    logEvent("Tail Cutter pompası (70.3 Fresh Water) devreye alındı.");
    closeFaceplate();
    evaluateProgress();
    return;
  }

  const isOtherShower = ["sw_3500", "cww_200", "cww_2800", "scww_2000"].includes(node.id);
  if (isOtherShower) {
    const bothRun = state.nodes.suction_press_m3.speedMode === "Run" && state.yankeeSpeed > 200 && state.wireSpeed > 200;
    if (!bothRun) {
      closeFaceplate();
      return showInterlockError("Press çıta yağlama hariç bu duş suları makine ve keçe RUN olup 200 m/dk üzerine çıkmadan start almaz!");
    }
    if (node.id === "sw_3500" && !state.nodes.osc_wire_needle.state.endsWith("run")) {
      closeFaceplate();
      return showInterlockError("Elek iğneli osilasyon motoru (Wire Needle - 1407) çalışmadan SCWW 3500 kPa devreye girmez!");
    }
    if (node.id === "cww_2800" && !state.nodes.osc_wire_fan.state.endsWith("run")) {
      closeFaceplate();
      return showInterlockError("Elek dökücü osilasyon motoru (Wire Fan - 1408) çalışmadan CWW 2800 kPa devreye girmez!");
    }
    if (node.id === "scww_2000" && !state.nodes.osc_felt_needle.state.endsWith("run")) {
      closeFaceplate();
      return showInterlockError("Keçe iğneli osilasyon motoru (Felt Needle - 2410) çalışmadan SCWW 2000 kPa devreye girmez!");
    }
  }

  node.state = "man-run";
  logEvent(`${node.label} manuel (mavi) modda çalıştırıldı — hat akışı başladı.`);
  closeFaceplate();
  evaluateProgress();
}

function handleButtonAction(node) {
  if (node.id === "vac_group_auto") {
    node.active = true;
    Object.values(state.nodes)
      .filter(n => n.screen === "turbo_vacuum" && n.type === "motor")
      .forEach(m => {
        m.mode = "Auto";
        m.state = m.state.endsWith("run") ? "auto-run" : "auto-stop";
      });
    logEvent("Vacuum Group Auto aktif: Sayfadaki tüm mavi motor ve pompalar yeşile (Auto) döndü.", "ok");
  } else if (node.id === "vac_group_start") {
    const vacMotors = Object.values(state.nodes).filter(n => n.screen === "turbo_vacuum" && n.type === "motor");
    const hasManual = vacMotors.some(m => m.mode !== "Auto");
    if (!state.nodes.vac_group_auto.active || hasManual) {
      closeFaceplate();
      return showInterlockError("Sayfayı önce Group Auto yapman lazım! Mavi (Manuel) motor/pompalar otomatiğe (Yeşil) alınmadan Group Start çalışmaz.");
    }
    if (state.wireSpeed < 120) {
      closeFaceplate();
      return showInterlockError("Makine ve keçe grubu 120 m/dk senkron hıza çıkmadan vakum grubu başlatılamaz!");
    }
    node.active = true;
    state.vacuumRunning = true;
    vacMotors.forEach(m => {
      m.mode = "Auto";
      m.state = "auto-run";
    });
    logEvent("Turbo Vakum Group Start devreye girdi — tüm motorlar çalışıyor (-40 kPa / -36 kPa emiş aktif).", "ok");
  } else if (node.id === "coating_start") {
    if (!state.showersReady) {
      closeFaceplate();
      return showInterlockError("Duşlar ve osilatörler devreye alınmadan Coating başlatılamaz!");
    }
    const coatMotors = [state.nodes.mod_pump, state.nodes.coat_pump, state.nodes.rel_pump];
    if (coatMotors.some(m => m.mode !== "Auto")) {
      closeFaceplate();
      return showInterlockError("Coating pompalarından biri Manuel (Mavi) modda! Grup start için hepsi Auto (Yeşil) olmalıdır.");
    }
    node.active = true;
    state.coatingRunning = true;
    coatMotors.forEach(m => { m.state = "auto-run"; });
    logEvent("Coating pompaları (Modifier, Coating, Release) devreye alındı.");
  } else if (node.id === "doc_cutoff" || node.id === "doc_creping" || node.id === "doc_cleaning") {
    if (node.active) {
      const activeDocs = [state.nodes.doc_cutoff.active, state.nodes.doc_creping.active, state.nodes.doc_cleaning.active].filter(Boolean).length;
      if ((state.pressClosed || state.pressLoaded) && activeDocs <= 1) {
        closeFaceplate();
        return showInterlockError("Pres basılı iken raspaların üçü birden açılamaz! En az bir raspa kesinlikle basılı kalmalıdır.");
      }
      node.active = false;
      logEvent(`${node.label} kaldırıldı (açıldı).`);
    } else {
      if (!state.coatingRunning) {
        closeFaceplate();
        return showInterlockError("10.9 Coating kimyasalları devreye alınmadan Yankee raspaları basılamaz!");
      }
      node.active = true;
      logEvent(`${node.label} basıldı.`);
    }
  } else if (node.id === "press_close") {
    const yankeeRun = state.nodes.yankee_m4.state.endsWith("run") && state.nodes.yankee_m5.state.endsWith("run");
    const wireRun = state.nodes.suction_press_m3.speedMode === "Run";
    const speedSynced = state.yankeeSpeed === state.wireSpeed && state.yankeeSpeed > 0;

    if (!yankeeRun || !wireRun || !speedSynced) {
      closeFaceplate();
      return showInterlockError("Yankee RUN'da iken keçe/elek grubu Crawl'da ise veya hızlar eşit değilse pres ne CLOSE ne LOAD olabilir!");
    }

    const activeDocs = [state.nodes.doc_cutoff.active, state.nodes.doc_creping.active, state.nodes.doc_cleaning.active].filter(Boolean).length;
    if (activeDocs < 2) {
      closeFaceplate();
      return showInterlockError("En az 2 raspa basılı olmadan Suction Press Roll yaklaştırılamaz (Close)!");
    }
    node.active = true;
    state.pressClosed = true;
    logEvent("Suction Press Roll CLOSE (yakınlaştırma) konumuna geçti.");
  } else if (node.id === "press_load") {
    const yankeeRun = state.nodes.yankee_m4.state.endsWith("run") && state.nodes.yankee_m5.state.endsWith("run");
    const wireRun = state.nodes.suction_press_m3.speedMode === "Run";
    const speedSynced = state.yankeeSpeed === state.wireSpeed && state.yankeeSpeed > 0;

    if (!yankeeRun || !wireRun || !speedSynced) {
      closeFaceplate();
      return showInterlockError("Yankee ve keçe/elek grubu ikisi birden RUN ve aynı hızda olmadan pres LOAD yapılamaz!");
    }
    if (!state.pressClosed) {
      closeFaceplate();
      return showInterlockError("Pres önce 'CLOSE' konumuna getirilmeden 'LOAD' (baskı) yapılamaz!");
    }
    node.active = true;
    state.pressLoaded = true;
    logEvent("Suction Press Roll LOAD (90 kN/m) baskıya girdi.");
  } else if (node.id === "scr_group_auto") {
    const scrMotors = Object.values(state.nodes).filter(n => n.screen === "approach_screens" && n.type === "motor");
    if (scrMotors.some(m => m.state === "fault")) {
      closeFaceplate();
      return showInterlockError("Dilution screen üzerinde FAULT (Kırmızı X) var! Önce arızayı resetleyin.");
    }
    node.active = true;
    scrMotors.forEach(m => {
      m.mode = "Auto";
      m.state = m.state.endsWith("run") ? "auto-run" : "auto-stop";
    });
    logEvent("Approach Auto aktif: Gruptaki tüm mavi motorlar yeşile (Auto) döndü.", "ok");
  } else if (node.id === "scr_group_start") {
    const scrMotors = Object.values(state.nodes).filter(n => n.screen === "approach_screens" && n.type === "motor");
    if (scrMotors.some(m => m.state === "fault")) {
      closeFaceplate();
      return showInterlockError("Grupta arızalı (Fault) motor var! Önce arızayı resetleyin.");
    }
    if (!state.nodes.scr_group_auto.active || scrMotors.some(m => m.mode !== "Auto")) {
      closeFaceplate();
      return showInterlockError("Sayfayı önce Approach Auto yapman lazım! Mavi motorlar otomatiğe (Yeşil) alınmadan Group Start çalışmaz.");
    }
    if (!state.nodes.hp_sealing_pump.state.endsWith("run")) {
      closeFaceplate();
      return showInterlockError("Yüksek Basınçlı (HP) Salmastra Suyu kapalı! 10.3 Fresh Water sayfasında üst hattaki HP Sealing Water'ı açmadan elekler start almaz.");
    }
    node.active = true;
    state.screensRunning = true;
    scrMotors.forEach(m => {
      m.mode = "Auto";
      m.state = "auto-run";
    });
    logEvent("SW Prim.screen, HW Prim.screen ve Dilution screen devreye girdi.", "ok");
  } else if (node.id === "dil_ctrl_start") {
    if (!state.screensRunning) {
      closeFaceplate();
      return showInterlockError("11.5 Approach Screens çalışmadan Dilution Control başlatılamaz!");
    }
    node.active = true;
    state.dilutionRunning = true;
    state.nodes.dil_motor.state = "auto-run";
    state.nodes.hbx_fill_btn.indicator = "white";
    logEvent("Dilution Control çalıştı! Headbox FILL kutucuğu beyaza döndü.");
  } else if (node.id === "hbx_fill_btn") {
    if (!state.dilutionRunning) {
      closeFaceplate();
      return showInterlockError("Önce Dilution Control motoruna Start vermelisiniz! (Fill kutucuğu kırmızı/kilitli)");
    }
    node.active = true;
    node.indicator = "green";
    state.headboxFilled = true;
    state.nodes.fan_pump_y.state = "auto-run";
    state.nodes.fan_pump_h.state = "auto-run";
    state.headboxPress = 140;
    state.jwRatio = 0.420;
    state.nodes.hbx_auto_btn.indicator = "white";
    logEvent("Headbox FILL aktif: Kısa ve uzun fan pompaları %20 doluma ulaştı. Hemen Headbox AUTO yapabilirsiniz.");
  } else if (node.id === "hbx_auto_btn") {
    if (!state.headboxFilled) {
      closeFaceplate();
      return showInterlockError("Önce 'Headbox FILL' yapıp fan pompalarını %20 doldurmalısınız! (Auto kutucuğu kırmızı)");
    }
    node.active = true;
    node.indicator = "green";
    state.headboxAuto = true;
    state.headboxPress = Math.round(state.yankeeSpeed * 0.467);
    state.jwRatio = 0.970;
    state.nodes.qcs_shortcuts_stock.indicator = "white";
    logEvent(`Headbox AUTO aktif (${state.headboxPress} kPa, Jet/Wire 0.970).`);
  } else if (node.id === "qcs_utm_start") {
    node.active = true;
    state.utmRunning = true;
    logEvent("UTM Start verildi ve devreye girdi.");
  } else if (node.id === "qcs_shortcuts_stock") {
    if (!state.headboxAuto || state.jwRatio < 0.770) {
      closeFaceplate();
      return showInterlockError("Jet/Wire oranı hedef toleransına (0.770+) ulaşmadan hamur almaya izin verilmez!");
    }
    if (!state.utmRunning) {
      closeFaceplate();
      return showInterlockError("UTM Start verilmeden makine hamur almaya izin vermez!");
    }
    node.active = true;
    node.indicator = "green";
    state.stockOn = true;
    state.stockFlow = 1000;
    logEvent("Shortcuts -> Stock ON aktif! Şimdi 70.3 Shower Water sayfasından Tail Cutter pompasına start verebilirsiniz.");
  } else if (node.id === "hood_wet_close") {
    if (!state.wetTempSet) {
      closeFaceplate();
      return showInterlockError("Yaş Kısım (Wet End) Hood'u kapatmadan önce altındaki 'Wet End Sıcaklığı'ndan 275°C veya 300°C girmelisiniz!");
    }
    if (!state.stockOn || state.stockFlow < 1000) {
      closeFaceplate();
      return showInterlockError("Stock ON deyip ilk hamur akışlarını girdikten sonra Hood'lar kapatılabilir!");
    }
    node.active = true;
    logEvent(`Yaş kısım (Wet End) Hood kapatıldı (${state.wetTemp}°C sıcak hava devrede).`);
  } else if (node.id === "hood_dry_close") {
    if (!state.dryTempSet) {
      closeFaceplate();
      return showInterlockError("Kuru Kısım (Dry End) Hood'u kapatmadan önce altındaki 'Dry End Sıcaklığı'ndan 275°C veya 300°C girmelisiniz!");
    }
    if (!state.nodes.hood_wet_close.active) {
      closeFaceplate();
      return showInterlockError("Önce Yaş Kısım (Wet End) Hood kapatılmalıdır!");
    }
    node.active = true;
    logEvent(`Kuru kısım (Dry End) Hood kapatıldı (${state.dryTemp}°C sıcak hava devrede).`);
  } else if (node.id === "qcs_thread_paper") {
    if (!state.nodes.sw_fresh.state.endsWith("run")) {
      closeFaceplate();
      return showInterlockError("70.3 Shower Water sayfasındaki Tail Cutter pompası çalıştırılmadan kağıt bağlanamaz!");
    }
    if (!state.hoodReady) {
      closeFaceplate();
      return showInterlockError("Wet End ve Dry End Hood'lar (sıcaklıkları girilip) kapatılmadan kağıt bağlanamaz!");
    }
    if (!state.reelReady) {
      closeFaceplate();
      return showInterlockError("Reel Drum (Run) ve Spool Starter hazır olmadan kağıt bağlanamaz!");
    }
    node.active = true;
    state.paperThreaded = true;
    logEvent("BAŞARILI! Kağıt bobine bağlandı ve makine RUN konumuna geçti.");
  }

  closeFaceplate();
  evaluateProgress();
}

function openInterlockModal() {
  const list = document.getElementById("il-checklist");
  list.innerHTML = "";

  const rules = [
    { ok: state.nodes.scww_350.state.endsWith("run"), text: "1. Press Çıta Yağlama Suyu (SCWW 350 kPa) çalışıyor" },
    { ok: state.nodes.suction_press_m3.speedMode === "Run" && state.yankeeSpeed === state.wireSpeed, text: "2. Yankee ve Keçe/Elek grubu ikisi birden RUN ve aynı hızda" },
    { ok: state.vacuumRunning, text: "3. Turbo Vakum sistemi devrede (-40 kPa)" },
    { ok: state.showersReady && state.yankeeSpeed > 200, text: "4. Hız > 200 m/dk + Osilasyonlar (1407/1408/2410) -> Ana duşlar devrede" },
    { ok: state.coatingRunning, text: "5. Coating kimyasal pompaları aktif" },
    { ok: state.pressLoaded, text: "6. İki grup RUN + En az 2 raspa basılı -> Suction Press CLOSE & LOAD" },
    { ok: state.nodes.hp_sealing_pump.state.endsWith("run"), text: "7. HP Sealing Water (10.3 Fresh Water üst hat) açık" },
    { ok: state.screensRunning && state.dilutionRunning, text: "8. Approach Screens ve Dilution Control çalışıyor" },
    { ok: state.headboxAuto, text: "9. Headbox FILL (%20) sonrası doğrudan Headbox AUTO aktif" },
    { ok: state.dryTempSet && state.wetTempSet && state.utmRunning && state.stockOn && state.nodes.sw_fresh.state.endsWith("run"), text: "10. Dry/Wet End sıcaklıkları (275/300°C) + UTM Start + Stock ON + Tail Cutter pompası aktif" },
    { ok: state.stockFlow >= 1000 && state.hoodReady && state.reelReady, text: "11. İlk hamur akışı girildi + Hood'lar kapalı + Reel Drum & Spool hazır" }
  ];

  rules.forEach(r => {
    const li = document.createElement("li");
    li.className = r.ok ? "ok" : "fail";
    li.textContent = (r.ok ? "✅ " : "⛔ ") + r.text;
    list.appendChild(li);
  });

  document.getElementById("interlock-modal").classList.remove("hidden");
}

document.getElementById("fp-close").onclick = closeFaceplate;
document.getElementById("btn-close-alert").onclick = hideInterlockError;
document.getElementById("btn-check-interlock").onclick = openInterlockModal;
document.getElementById("il-close").onclick = () => document.getElementById("interlock-modal").classList.add("hidden");
document.getElementById("chk-coach-mode").onchange = () => { renderMissionPanel(); renderHotspots(); };
document.getElementById("btn-reset-sim").onclick = () => { initState(); evaluateProgress(); };

function toggleEditor() {
  editorMode = !editorMode;
  document.getElementById("editor-banner").classList.toggle("hidden", !editorMode);
  logEvent(editorMode ? "Koordinat düzenleme modu açıldı (sürüklediğiniz her ikon otomatik kaydedilir)." : "Koordinat düzenleme modu kapatıldı.");
}

document.getElementById("btn-toggle-editor").onclick = toggleEditor;
window.addEventListener("keydown", (e) => {
  if (e.altKey && (e.key === "e" || e.key === "E")) toggleEditor();
});

document.getElementById("btn-export-coords").onclick = () => {
  saveCoordinatesToBrowser();
  const coords = Object.values(state.nodes).map(n => ({ id: n.id, screen: n.screen, x: n.x, y: n.y }));
  navigator.clipboard.writeText(JSON.stringify(coords, null, 2));
  alert("Tüm ikon konumları tarayıcı hafızasına kaydedildi ve panoya kopyalandı!");
};

initState();
evaluateProgress();
