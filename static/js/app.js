/**
 * Main Application Controller for GharWapas.
 * Connects Voice Engine, Multilingual Dialogue Manager, Offline Cache,
 * Patient Dashboard, Onboarding Extractor, and Caregiver Mode.
 */
(() => {
  const CACHE_PREFIX = "gharwapas_patient_";
  const QUEUE_KEY = "gharwapas_sync_queue";

  let patients = [];
  let activePatient = null;
  let activeLang = "kn";
  let session = null;
  let simulatedOffline = false;
  let slowPace = true;
  let caregiverUnlocked = false;
  let extractedDraft = null;
  let activeReminderMed = null;

  const els = {
    uiAppTitle: document.getElementById("uiAppTitle"),
    uiSubtitle: document.getElementById("uiSubtitle"),
    patientSelect: document.getElementById("patientSelect"),
    verifiedBadge: document.getElementById("verifiedBadge"),
    verifiedMeta: document.getElementById("verifiedMeta"),
    demoBadge: document.getElementById("demoBadge"),
    syncBadge: document.getElementById("syncBadge"),
    toggleOfflineBtn: document.getElementById("toggleOfflineBtn"),
    offlineBanner: document.getElementById("offlineBanner"),
    offlineBannerText: document.getElementById("offlineBannerText"),
    emergencyBanner: document.getElementById("emergencyBanner"),
    emergencyTitle: document.getElementById("emergencyTitle"),
    emergencyMessage: document.getElementById("emergencyMessage"),
    emergencySub: document.getElementById("emergencySub"),
    emergencyAlertCaregiverBtn: document.getElementById("emergencyAlertCaregiverBtn"),
    resetEmergencyBtn: document.getElementById("resetEmergencyBtn"),
    stepStageBadge: document.getElementById("stepStageBadge"),
    micBtn: document.getElementById("micBtn"),
    micLabel: document.getElementById("micLabel"),
    audioMeterFill: document.getElementById("audioMeterFill"),
    repeatAudioBtn: document.getElementById("repeatAudioBtn"),
    uiRepeatLast: document.getElementById("uiRepeatLast"),
    paceToggleBtn: document.getElementById("paceToggleBtn"),
    restartFlowBtn: document.getElementById("restartFlowBtn"),
    chatFeed: document.getElementById("chatFeed"),
    quickPhrases: document.getElementById("quickPhrases"),
    textFallbackForm: document.getElementById("textFallbackForm"),
    textFallbackInput: document.getElementById("textFallbackInput"),
    textSendBtn: document.getElementById("textSendBtn"),
    medScheduleList: document.getElementById("medScheduleList"),
    medProgressBadge: document.getElementById("medProgressBadge"),
    appointmentsList: document.getElementById("appointmentsList"),
    dietPrecautionsBox: document.getElementById("dietPrecautionsBox"),
    caregiverConnBadge: document.getElementById("caregiverConnBadge"),
    caregiverCardBody: document.getElementById("caregiverCardBody"),
    recentCheckinsList: document.getElementById("recentCheckinsList"),
    uiTodaysMeds: document.getElementById("uiTodaysMeds"),
    uiAppointments: document.getElementById("uiAppointments"),
    uiPrecautions: document.getElementById("uiPrecautions"),
    uiCaregiverStatus: document.getElementById("uiCaregiverStatus"),
    uiCheckinTitle: document.getElementById("uiCheckinTitle"),
    // Onboarding
    obName: document.getElementById("obName"),
    obAge: document.getElementById("obAge"),
    obLang: document.getElementById("obLang"),
    obDischargeDate: document.getElementById("obDischargeDate"),
    obHospital: document.getElementById("obHospital"),
    obProcedure: document.getElementById("obProcedure"),
    obCaregiverName: document.getElementById("obCaregiverName"),
    obCaregiverPhone: document.getElementById("obCaregiverPhone"),
    obCaregiverPin: document.getElementById("obCaregiverPin"),
    obConsent: document.getElementById("obConsent"),
    obFileUpload: document.getElementById("obFileUpload"),
    obDischargeText: document.getElementById("obDischargeText"),
    loadSampleCleanBtn: document.getElementById("loadSampleCleanBtn"),
    loadSampleAmbiguousBtn: document.getElementById("loadSampleAmbiguousBtn"),
    extractPlanBtn: document.getElementById("extractPlanBtn"),
    extractionReviewCard: document.getElementById("extractionReviewCard"),
    extractFlagsBadge: document.getElementById("extractFlagsBadge"),
    extractFlagsBox: document.getElementById("extractFlagsBox"),
    extractMedsEditor: document.getElementById("extractMedsEditor"),
    addManualMedBtn: document.getElementById("addManualMedBtn"),
    extractExtraEditor: document.getElementById("extractExtraEditor"),
    saveVerifiedPlanBtn: document.getElementById("saveVerifiedPlanBtn"),
    // Caregiver
    caregiverLockCard: document.getElementById("caregiverLockCard"),
    caregiverDashboard: document.getElementById("caregiverDashboard"),
    cgPinInput: document.getElementById("cgPinInput"),
    cgAuthError: document.getElementById("cgAuthError"),
    cgUnlockBtn: document.getElementById("cgUnlockBtn"),
    cgLockBtn: document.getElementById("cgLockBtn"),
    cgPatientName: document.getElementById("cgPatientName"),
    cgMetaInfo: document.getElementById("cgMetaInfo"),
    cgConsentStatus: document.getElementById("cgConsentStatus"),
    toggleConsentBtn: document.getElementById("toggleConsentBtn"),
    cgAlertsList: document.getElementById("cgAlertsList"),
    cgMedMatrix: document.getElementById("cgMedMatrix"),
    cgAppointmentsList: document.getElementById("cgAppointmentsList"),
    cgAddApptForm: document.getElementById("cgAddApptForm"),
    cgApptTitle: document.getElementById("cgApptTitle"),
    cgApptDate: document.getElementById("cgApptDate"),
    cgApptTime: document.getElementById("cgApptTime"),
    cgApptNotes: document.getElementById("cgApptNotes"),
    cgCheckinsList: document.getElementById("cgCheckinsList"),
    // Reminder toast
    reminderToast: document.getElementById("reminderToast"),
    reminderToastText: document.getElementById("reminderToastText"),
    reminderTakenBtn: document.getElementById("reminderTakenBtn"),
    reminderDismissBtn: document.getElementById("reminderDismissBtn"),
  };

  function isOffline() {
    return simulatedOffline || !navigator.onLine;
  }

  function cachePatientLocally(patient) {
    if (!patient || !patient.id) return;
    try {
      localStorage.setItem(CACHE_PREFIX + patient.id, JSON.stringify(patient));
      localStorage.setItem("gharwapas_last_patient_id", patient.id);
    } catch (_) {}
  }

  function loadCachedPatient(id) {
    try {
      const raw = localStorage.getItem(CACHE_PREFIX + id);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  async function apiFetch(url, options = {}) {
    if (isOffline()) {
      throw new Error("OFFLINE");
    }
    const resp = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data.error || `HTTP ${resp.status}`);
    }
    return data;
  }

  function queueOfflineAction(url, method, body) {
    try {
      const q = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
      q.push({ url, method, body, ts: Date.now() });
      localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
    } catch (_) {}
  }

  async function flushOfflineQueue() {
    if (isOffline()) return;
    try {
      const q = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
      if (!q.length) return;
      const remaining = [];
      for (const item of q) {
        try {
          await apiFetch(item.url, { method: item.method, body: JSON.stringify(item.body) });
        } catch (_) {
          remaining.push(item);
        }
      }
      localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
    } catch (_) {}
  }

  function updateSyncStatusUI() {
    const L = window.GharWapasI18n.getLang(activeLang);
    if (isOffline()) {
      els.syncBadge.className = "badge badge-warn";
      els.syncBadge.textContent = "● Offline (Local Plan)";
      els.offlineBanner.classList.remove("hidden");
      const vTime = (activePatient && activePatient.carePlan && activePatient.carePlan.lastVerifiedAt) || "Unknown";
      els.offlineBannerText.textContent = `${L.prompts.offlineNotice} (Verified: ${vTime})`;
      els.toggleOfflineBtn.textContent = "Go Back Online";
    } else {
      els.syncBadge.className = "badge badge-verified";
      els.syncBadge.textContent = "● Online Synced";
      els.offlineBanner.classList.add("hidden");
      els.toggleOfflineBtn.textContent = "Simulate Offline";
    }
  }

  async function loadPatients(selectId = null) {
    try {
      await flushOfflineQueue();
      const data = await apiFetch("/api/patients");
      patients = data.patients || [];
      patients.forEach(cachePatientLocally);
    } catch (_) {
      // Fallback to localStorage cache
      const cached = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(CACHE_PREFIX)) {
          try {
            cached.push(JSON.parse(localStorage.getItem(k)));
          } catch (_) {}
        }
      }
      if (cached.length) patients = cached;
    }

    renderPatientSelector(selectId);
  }

  function renderPatientSelector(preferredId = null) {
    els.patientSelect.innerHTML = "";
    patients.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = `${p.name} (${p.preferredLanguage.toUpperCase()})${p.isDemo ? " · Demo" : ""}`;
      els.patientSelect.appendChild(opt);
    });

    const targetId =
      preferredId ||
      (activePatient && activePatient.id) ||
      localStorage.getItem("gharwapas_last_patient_id") ||
      (patients[0] && patients[0].id);

    const chosen = patients.find((p) => p.id === targetId) || patients[0];
    if (chosen) {
      els.patientSelect.value = chosen.id;
      setActivePatient(chosen, true);
    }
  }

  function setActivePatient(patient, resetChat = false) {
    activePatient = patient;
    cachePatientLocally(patient);
    caregiverUnlocked = false;
    els.caregiverLockCard.classList.remove("hidden");
    els.caregiverDashboard.classList.add("hidden");
    els.cgAuthError.classList.add("hidden");

    if (resetChat) {
      activeLang = patient.preferredLanguage || "kn";
      startFreshConversation(false);
    }
    renderLanguageUI();
    renderDashboard();
    updateSyncStatusUI();
  }

  function renderLanguageUI() {
    const L = window.GharWapasI18n.getLang(activeLang);
    document.querySelectorAll(".lang-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.lang === activeLang);
    });

    els.uiAppTitle.textContent = L.ui.appTitle;
    els.uiSubtitle.textContent = L.ui.subtitle;
    els.micLabel.textContent = L.ui.tapToSpeak;
    els.uiRepeatLast.textContent = L.ui.repeatLast;
    els.textFallbackInput.placeholder = L.ui.typeInstead;
    els.textSendBtn.textContent = L.ui.send;
    els.uiTodaysMeds.textContent = `💊 ${L.ui.todaysMeds}`;
    els.uiAppointments.textContent = `🏥 ${L.ui.appointments}`;
    els.uiPrecautions.textContent = `🥗 ${L.ui.precautions}`;
    els.uiCaregiverStatus.textContent = `👨‍👩‍👧 ${L.ui.caregiverStatus}`;
    els.uiCheckinTitle.textContent = L.ui.checkinTitle;
    els.emergencyTitle.textContent = `⚠️ ${L.ui.emergencyTitle}`;
    els.emergencySub.textContent = L.ui.emergencySub;

    // Render quick tap phrases
    els.quickPhrases.innerHTML = "";
    L.quickPhrases.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "phrase-btn";
      btn.textContent = item.label;
      btn.addEventListener("click", () => handleUserUtterance(item.query, { displayLabel: item.label }));
      els.quickPhrases.appendChild(btn);
    });
  }

  function startFreshConversation(speakGreeting = true) {
    session = window.GharWapasDialogue.createSession(activeLang);
    els.chatFeed.innerHTML = "";
    els.emergencyBanner.classList.add("hidden");
    const greet = window.GharWapasDialogue.buildGreeting(session, activePatient);
    els.stepStageBadge.textContent = greet.stepLabel;
    appendChatMessage("ai", greet.reply, { stepLabel: greet.stepLabel });
    if (speakGreeting) {
      speakWithUI(greet.reply, activeLang);
    }
  }

  function appendChatMessage(sender, text, meta = {}) {
    const div = document.createElement("div");
    div.className = `msg ${sender === "ai" ? "msg-ai" : "msg-user"}${meta.urgent ? " urgent" : ""}`;

    const metaEl = document.createElement("div");
    metaEl.className = "msg-meta";
    if (sender === "ai") {
      metaEl.textContent = `GharWapas · ${meta.stepLabel || "Assistant"}`;
    } else {
      const mixBadge = meta.codeSwitched ? ` · Code-Switched (${meta.detectedLang.toUpperCase()}+EN)` : "";
      metaEl.textContent = `Patient${mixBadge}`;
    }

    const bodyEl = document.createElement("div");
    bodyEl.textContent = text;

    div.appendChild(metaEl);
    div.appendChild(bodyEl);
    els.chatFeed.appendChild(div);
    els.chatFeed.scrollTop = els.chatFeed.scrollHeight;
  }

  function speakWithUI(text, langCode) {
    els.micBtn.classList.add("speaking");
    const L = window.GharWapasI18n.getLang(langCode);
    els.micLabel.textContent = L.ui.speaking;
    window.GharWapasVoice.speak(
      text,
      langCode,
      () => {},
      () => {
        els.micBtn.classList.remove("speaking");
        els.micLabel.textContent = L.ui.tapToSpeak;
      }
    );
  }

  async function executeDialogueActions(actions = []) {
    for (const act of actions) {
      if (act.type === "update_teachback") {
        const { medId, teachBackStatus } = act.payload;
        const med = (activePatient.carePlan.medications || []).find((m) => m.id === medId);
        if (med) med.teachBackStatus = teachBackStatus;
        await persistMedUpdate(medId, null, null, teachBackStatus);
      } else if (act.type === "mark_med") {
        const { medId, slot, status } = act.payload;
        await persistMedUpdate(medId, slot, status, null);
      } else if (act.type === "save_checkin") {
        await persistCheckIn(act.payload);
      } else if (act.type === "create_alert") {
        await persistAlert(act.payload);
      }
    }
    cachePatientLocally(activePatient);
    renderDashboard();
    if (caregiverUnlocked) renderCaregiverDashboard();
  }

  async function persistMedUpdate(medId, slot, status, teachBackStatus) {
    const med = (activePatient.carePlan.medications || []).find((m) => m.id === medId);
    if (med) {
      if (slot && status) {
        med.statusBySlot = med.statusBySlot || {};
        med.statusBySlot[slot] = status;
      }
      if (teachBackStatus) {
        med.teachBackStatus = teachBackStatus;
      }
    }
    const url = `/api/patients/${activePatient.id}/medicines/${medId}/status`;
    const body = { slot, status, teachBackStatus };
    try {
      const res = await apiFetch(url, { method: "POST", body: JSON.stringify(body) });
      activePatient = res.patient;
      cachePatientLocally(activePatient);
    } catch (_) {
      queueOfflineAction(url, "POST", body);
    }
    renderDashboard();
    if (caregiverUnlocked) renderCaregiverDashboard();
  }

  async function persistCheckIn(payload) {
    const url = `/api/patients/${activePatient.id}/check-ins`;
    try {
      const res = await apiFetch(url, { method: "POST", body: JSON.stringify(payload) });
      activePatient = res.patient;
    } catch (_) {
      activePatient.checkIns = activePatient.checkIns || [];
      activePatient.checkIns.unshift({
        id: `chk-local-${Date.now()}`,
        timestamp: new Date().toLocaleString() + " (Offline)",
        ...payload,
      });
      queueOfflineAction(url, "POST", payload);
    }
    cachePatientLocally(activePatient);
  }

  async function persistAlert(payload) {
    const url = `/api/patients/${activePatient.id}/alerts`;
    try {
      const res = await apiFetch(url, { method: "POST", body: JSON.stringify(payload) });
      activePatient = res.patient;
    } catch (_) {
      activePatient.alerts = activePatient.alerts || [];
      activePatient.alerts.unshift({
        id: `alt-local-${Date.now()}`,
        timestamp: new Date().toLocaleString() + " (Offline)",
        acknowledged: false,
        ...payload,
      });
      queueOfflineAction(url, "POST", payload);
    }
    cachePatientLocally(activePatient);
  }

  async function handleUserUtterance(rawText, options = {}) {
    const text = (rawText || "").trim();
    if (!text || !activePatient) return;

    // Clear highlighted phrase buttons
    document.querySelectorAll(".phrase-btn").forEach((b) => b.classList.remove("highlighted"));

    const preNlu = window.GharWapasNLU.detectLanguageAndMix(text, activeLang);
    appendChatMessage("user", options.displayLabel || text, preNlu);

    const turn = window.GharWapasDialogue.processTurn(session, text, activePatient);
    els.stepStageBadge.textContent = turn.stepLabel || "Active";

    if (turn.urgentEmergency) {
      els.emergencyBanner.classList.remove("hidden");
      els.emergencyMessage.textContent = turn.reply;
    }

    appendChatMessage("ai", turn.reply, {
      stepLabel: turn.stepLabel,
      urgent: Boolean(turn.urgentEmergency),
    });

    speakWithUI(turn.reply, activeLang);
    await executeDialogueActions(turn.actions || []);
  }

  function handleVoiceNoise(heardText = "") {
    const L = window.GharWapasI18n.getLang(activeLang);
    const msg = heardText
      ? `${L.prompts.noisyAudio} (Heard unclear: "${heardText}")`
      : L.prompts.noisyAudio;
    els.stepStageBadge.textContent = "Voice Guard · Background Noise";
    appendChatMessage("ai", msg, { stepLabel: "Background Noise Detected" });
    speakWithUI(L.prompts.noisyAudio, activeLang);
    document.querySelectorAll(".phrase-btn").forEach((b) => b.classList.add("highlighted"));
  }

  function handleVoiceSilence() {
    const L = window.GharWapasI18n.getLang(activeLang);
    els.stepStageBadge.textContent = "Voice Guard · Silence Fallback";
    appendChatMessage("ai", L.prompts.silencePrompt, { stepLabel: "Silence Prompt" });
    speakWithUI(L.prompts.silencePrompt, activeLang);
    document.querySelectorAll(".phrase-btn").forEach((b) => b.classList.add("highlighted"));
  }

  function renderDashboard() {
    if (!activePatient) return;
    const plan = activePatient.carePlan || {};
    const L = window.GharWapasI18n.getLang(activeLang);

    // Verification & Demo Badges
    if (plan.verified) {
      els.verifiedBadge.className = "badge badge-verified";
      els.verifiedBadge.textContent = "✓ Verified Care Plan";
    } else {
      els.verifiedBadge.className = "badge badge-warn";
      els.verifiedBadge.textContent = "⚠️ Needs Verification";
    }
    els.verifiedMeta.textContent = `${L.ui.lastVerified}: ${plan.lastVerifiedAt || "Pending"} · By ${plan.verifiedBy || "Caregiver"}`;
    els.demoBadge.classList.toggle("hidden", !activePatient.isDemo);

    // Today's Medicines
    const meds = plan.medications || [];
    let totalSlots = 0;
    let takenSlots = 0;
    els.medScheduleList.innerHTML = "";

    if (!meds.length) {
      els.medScheduleList.innerHTML = `<p style="color:var(--text-muted);">No medicines added yet. Use Onboarding to add or extract a discharge summary.</p>`;
    }

    meds.forEach((med) => {
      const slots = med.slots || ["morning"];
      const statusMap = med.statusBySlot || {};
      slots.forEach((s) => {
        totalSlots += 1;
        if (statusMap[s] === "taken") takenSlots += 1;
      });

      const card = document.createElement("div");
      card.className = `med-card${med.needsVerification ? " needs-verify" : ""}`;

      const tbStatus = med.teachBackStatus || "pending";
      const tbBadge =
        tbStatus === "verified"
          ? `<span class="badge badge-verified">🧠 Teach-Back Verified</span>`
          : tbStatus === "caregiver_help"
          ? `<span class="badge badge-danger">👨‍👩‍👧 Caregiver Help Requested</span>`
          : tbStatus === "needs_clarification"
          ? `<span class="badge badge-warn">🧠 Needs Clarification</span>`
          : `<span class="badge badge-neutral">🧠 Teach-Back Pending</span>`;

      const slotBadges = slots
        .map((slot, idx) => {
          const st = statusMap[slot] || "upcoming";
          const timeStr = (med.times && med.times[idx]) || slot;
          const cls =
            st === "taken"
              ? "badge-verified"
              : st === "missed"
              ? "badge-danger"
              : st === "due"
              ? "badge-warn"
              : "badge-info";
          return `<span class="badge ${cls}">${slot.toUpperCase()} (${timeStr}): ${st.toUpperCase()}</span>`;
        })
        .join(" ");

      card.innerHTML = `
        <div class="med-header">
          <div>
            <h3 class="med-name">${med.name} <span style="font-weight:600; color:var(--primary);">${med.dosage}</span></h3>
            <div class="med-meta">${med.quantity} · <strong>${med.foodRelation}</strong> · ${med.instructions}</div>
          </div>
          ${tbBadge}
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px;">${slotBadges}</div>
        ${
          med.needsVerification
            ? `<div class="alert-card" style="margin-bottom:10px;">⚠️ <strong>Needs Human Verification:</strong> ${(med.verificationIssues || []).join("; ")}</div>`
            : ""
        }
        <div class="med-actions"></div>
      `;

      const actionsEl = card.querySelector(".med-actions");
      slots.forEach((slot) => {
        const st = statusMap[slot] || "upcoming";
        if (st !== "taken") {
          const takeBtn = document.createElement("button");
          takeBtn.className = "btn btn-success";
          takeBtn.style.padding = "8px 14px";
          takeBtn.textContent = `✓ ${L.ui.markTaken} (${slot})`;
          takeBtn.addEventListener("click", () => persistMedUpdate(med.id, slot, "taken", null));
          actionsEl.appendChild(takeBtn);
        }
      });

      const tbBtn = document.createElement("button");
      tbBtn.className = "btn btn-secondary";
      tbBtn.style.padding = "8px 14px";
      tbBtn.textContent = "🧠 Practice Teach-Back";
      tbBtn.addEventListener("click", () => {
        session.teachBackTargetMed = med;
        session.teachBackAttempts = 0;
        session.state = window.GharWapasDialogue.STATES.AWAITING_TEACHBACK;
        const prompt = L.prompts.teachBackIntro(`${med.name} ${med.dosage} (${med.instructions})`);
        els.stepStageBadge.textContent = "Step 5 · Teach-Back Check";
        appendChatMessage("ai", prompt, { stepLabel: "Teach-Back Check" });
        speakWithUI(prompt, activeLang);
      });
      actionsEl.appendChild(tbBtn);

      els.medScheduleList.appendChild(card);
    });

    els.medProgressBadge.textContent = `${takenSlots} / ${totalSlots} taken`;
    els.medProgressBadge.className = `badge ${takenSlots === totalSlots && totalSlots > 0 ? "badge-verified" : "badge-info"}`;

    // Appointments
    const appts = plan.appointments || [];
    els.appointmentsList.innerHTML = appts.length
      ? appts
          .map(
            (a) => `
          <div class="med-card">
            <strong>${a.title}</strong>
            <div class="med-meta">📅 ${a.date} at ${a.time} · ${a.doctor}</div>
            <div style="font-size:0.92rem;">📍 ${a.location}<br/>📝 ${a.notes || "Bring discharge sheet"}</div>
          </div>`
          )
          .join("")
      : `<p style="color:var(--text-muted);">No upcoming appointments recorded.</p>`;

    // Diet & Precautions
    const diet = plan.diet || { eat: [], avoid: [] };
    const precs = plan.precautions || [];
    els.dietPrecautionsBox.innerHTML = `
      <div style="margin-bottom:10px;">
        <strong style="color:var(--danger);">🚫 Avoid:</strong>
        <ul style="margin:4px 0 8px 20px;">${(diet.avoid || []).map((i) => `<li>${i}</li>`).join("")}</ul>
        <strong style="color:var(--success);">✅ Eat / Recommended:</strong>
        <ul style="margin:4px 0 8px 20px;">${(diet.eat || []).map((i) => `<li>${i}</li>`).join("")}</ul>
        <strong style="color:var(--primary-dark);">🛡️ Precautions:</strong>
        <ul style="margin:4px 0 0 20px;">${precs.map((i) => `<li>${i}</li>`).join("")}</ul>
      </div>
    `;

    // Caregiver Connection & Recent Check-ins
    const cg = activePatient.caregiver || {};
    els.caregiverConnBadge.className = `badge ${cg.consentGranted && cg.connected ? "badge-verified" : "badge-warn"}`;
    els.caregiverConnBadge.textContent = cg.consentGranted ? "Connected & Consented" : "Consent Paused";

    els.caregiverCardBody.innerHTML = `
      <p style="margin:0 0 8px;"><strong>${cg.name || "Caregiver"}</strong> · ${cg.phone || "No phone"}<br/>
      <span style="color:var(--text-muted); font-size:0.9rem;">Status: ${cg.lastSeen || "Linked"}</span></p>
      <button id="patientHelpBtn" class="btn btn-warning" style="width:100%;">📞 ${L.ui.callCaregiver}</button>
    `;
    document.getElementById("patientHelpBtn").addEventListener("click", async () => {
      await persistAlert({
        type: "caregiver_help",
        severity: "warning",
        title: "Patient Requested Help from Dashboard",
        message: `${activePatient.name} tapped 'Alert Family Caregiver'.`,
      });
      appendChatMessage("ai", L.prompts.caregiverNotified, { stepLabel: "Caregiver Notified" });
      speakWithUI(L.prompts.caregiverNotified, activeLang);
      renderDashboard();
    });

    const checkIns = activePatient.checkIns || [];
    els.recentCheckinsList.innerHTML = checkIns.length
      ? checkIns
          .slice(0, 4)
          .map(
            (c) => `
          <div class="alert-card ${c.discomfortReported ? "critical" : ""}" style="border-left-color:${c.discomfortReported ? "var(--danger)" : "var(--success)"}; background:${c.discomfortReported ? "var(--danger-bg)" : "#f0fdf4"};">
            <strong>${c.timestamp}</strong> — ${c.feeling}
            ${c.notes ? `<div style="font-size:0.88rem; color:var(--text-muted);">${c.notes}</div>` : ""}
          </div>`
          )
          .join("")
      : `<p style="color:var(--text-muted);">No check-ins recorded today yet.</p>`;
  }

  // ==================== ONBOARDING & EXTRACTION ====================
  const SAMPLE_CLEAN_SUMMARY = `DISCHARGE MEDICATIONS:
Tab. Ecosprin AV 75mg/20mg - 1 tablet morning after breakfast
Tab. Metformin 500mg - 1-0-1 after food
Tab. Pantoprazole 40mg - 1 tablet morning before breakfast

FOLLOW-UP APPOINTMENTS:
Cardiology Review with Dr. Rao on 15 Dec 2026 at 10:30 AM

DIET INSTRUCTIONS:
- Eat soft home-cooked food like idli, dal, steamed vegetables
- Avoid salty pickles, fried food, and sugary drinks

PRECAUTIONS:
- Do not lift heavy objects above 3 kg for 2 weeks
- Keep surgical dressing clean and dry`;

  const SAMPLE_AMBIGUOUS_SUMMARY = `DISCHARGE MEDICATIONS:
Tab. Atorva - take daily
Tab. Metformin 500mg - 1 tablet before and after food
Tab. Metformin 500mg - night after dinner

FOLLOW-UP APPOINTMENTS:
Review visit next week at OPD

DIET INSTRUCTIONS:
- Avoid spicy and oily food`;

  function renderExtractionEditor() {
    if (!extractedDraft) return;
    els.extractionReviewCard.classList.remove("hidden");

    const flags = extractedDraft.flags || [];
    els.extractFlagsBadge.className = `badge ${flags.length ? "badge-warn" : "badge-verified"}`;
    els.extractFlagsBadge.textContent = flags.length ? `⚠️ ${flags.length} Item(s) Need Review` : "✓ Clean Extraction";
    els.extractFlagsBox.innerHTML = flags.length
      ? `<div class="alert-card"><strong>Flagged for Human Verification:</strong><ul style="margin:6px 0 0 18px;">${flags
          .map((f) => `<li>${f}</li>`)
          .join("")}</ul></div>`
      : "";

    els.extractMedsEditor.innerHTML = "";
    extractedDraft.medications.forEach((med, idx) => {
      const row = document.createElement("div");
      row.className = `extract-row${med.needsVerification ? " flagged" : ""}`;
      row.innerHTML = `
        <div class="form-grid">
          <div class="field">
            <label>Medicine Name</label>
            <input type="text" value="${med.name}" data-field="name" />
          </div>
          <div class="field">
            <label>Dosage (mg/ml)</label>
            <input type="text" value="${med.dosage}" data-field="dosage" />
          </div>
          <div class="field">
            <label>Food Timing</label>
            <select data-field="foodRelation">
              <option value="After breakfast" ${med.foodRelation === "After breakfast" ? "selected" : ""}>After breakfast</option>
              <option value="Before breakfast" ${med.foodRelation === "Before breakfast" ? "selected" : ""}>Before breakfast</option>
              <option value="After food" ${med.foodRelation === "After food" ? "selected" : ""}>After food</option>
              <option value="Before food" ${med.foodRelation === "Before food" ? "selected" : ""}>Before food</option>
              <option value="After dinner" ${med.foodRelation === "After dinner" ? "selected" : ""}>After dinner</option>
              <option value="Needs verification" ${med.foodRelation === "Needs verification" ? "selected" : ""}>Needs verification</option>
            </select>
          </div>
          <div class="field">
            <label>Time Slots (comma-separated: morning, afternoon, night)</label>
            <input type="text" value="${(med.slots || []).join(", ")}" data-field="slots" />
          </div>
        </div>
        <div class="field" style="margin-top:8px;">
          <label>Instructions</label>
          <input type="text" value="${med.instructions}" data-field="instructions" />
        </div>
        <div style="margin-top:8px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <label style="display:flex; align-items:center; gap:6px; font-weight:700;">
            <input type="checkbox" ${!med.needsVerification ? "checked" : ""} data-field="confirmMed" style="width:18px; height:18px;" />
            Verified accurate against hospital paper sheet
          </label>
          <button type="button" class="btn btn-danger" style="padding:6px 12px; min-height:38px;" data-remove="${idx}">Remove</button>
        </div>
      `;

      row.querySelectorAll("input, select").forEach((inp) => {
        inp.addEventListener("change", (e) => {
          const f = e.target.dataset.field;
          if (f === "confirmMed") {
            med.needsVerification = !e.target.checked;
            med.verified = e.target.checked;
            row.classList.toggle("flagged", med.needsVerification);
          } else if (f === "slots") {
            med.slots = e.target.value.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
            med.statusBySlot = {};
            med.slots.forEach((s) => (med.statusBySlot[s] = "upcoming"));
          } else {
            med[f] = e.target.value;
          }
        });
      });

      row.querySelector("[data-remove]").addEventListener("click", () => {
        extractedDraft.medications.splice(idx, 1);
        renderExtractionEditor();
      });

      els.extractMedsEditor.appendChild(row);
    });

    const apptsText = (extractedDraft.appointments || []).map((a) => `${a.title} | ${a.date} | ${a.time}`).join("\n");
    const avoidText = ((extractedDraft.diet && extractedDraft.diet.avoid) || []).join("\n");
    const eatText = ((extractedDraft.diet && extractedDraft.diet.eat) || []).join("\n");
    const precText = (extractedDraft.precautions || []).join("\n");

    els.extractExtraEditor.innerHTML = `
      <div class="field">
        <label>Appointments (Title | Date | Time — one per line)</label>
        <textarea id="editApptsText" rows="2">${apptsText}</textarea>
      </div>
      <div class="form-grid">
        <div class="field">
          <label>Foods to Avoid (one per line)</label>
          <textarea id="editAvoidText" rows="3">${avoidText}</textarea>
        </div>
        <div class="field">
          <label>Recommended Foods (one per line)</label>
          <textarea id="editEatText" rows="3">${eatText}</textarea>
        </div>
      </div>
      <div class="field">
        <label>Recovery Precautions (one per line)</label>
        <textarea id="editPrecText" rows="3">${precText}</textarea>
      </div>
    `;
  }

  // ==================== CAREGIVER MODE ====================
  function renderCaregiverDashboard() {
    if (!activePatient) return;
    const cg = activePatient.caregiver || {};
    els.cgPatientName.textContent = activePatient.name;
    els.cgMetaInfo.textContent = `${cg.name} (${cg.phone})`;
    els.cgConsentStatus.textContent = cg.consentGranted
      ? `Active (Granted ${cg.consentUpdatedAt || ""})`
      : "Paused by Patient";

    const alerts = activePatient.alerts || [];
    els.cgAlertsList.innerHTML = alerts.length
      ? alerts
          .map(
            (a) => `
          <div class="alert-card ${a.severity === "critical" ? "critical" : ""}">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <strong>${a.title}</strong>
              <span class="badge ${a.acknowledged ? "badge-verified" : "badge-warn"}">${a.acknowledged ? "Acknowledged" : "Open"}</span>
            </div>
            <p style="margin:6px 0;">${a.message}</p>
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <small>${a.timestamp}</small>
              ${!a.acknowledged ? `<button class="sim-btn" data-ack="${a.id}">✓ Acknowledge</button>` : ""}
            </div>
          </div>`
          )
          .join("")
      : `<p style="color:var(--text-muted);">No open alerts.</p>`;

    els.cgAlertsList.querySelectorAll("[data-ack]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const aid = btn.dataset.ack;
        try {
          const res = await apiFetch(`/api/patients/${activePatient.id}/alerts/${aid}/ack`, { method: "POST", body: "{}" });
          activePatient = res.patient;
          cachePatientLocally(activePatient);
        } catch (_) {
          const found = (activePatient.alerts || []).find((x) => x.id === aid);
          if (found) found.acknowledged = true;
        }
        renderCaregiverDashboard();
      });
    });

    const meds = (activePatient.carePlan && activePatient.carePlan.medications) || [];
    els.cgMedMatrix.innerHTML = meds
      .map((m) => {
        const tb = m.teachBackStatus || "pending";
        const tbClass = tb === "verified" ? "badge-verified" : tb === "caregiver_help" ? "badge-danger" : "badge-warn";
        return `
          <div class="med-card" style="margin-bottom:8px;">
            <strong>${m.name} (${m.dosage})</strong> — ${m.foodRelation}
            <div style="margin-top:6px; display:flex; gap:8px; flex-wrap:wrap;">
              <span class="badge ${tbClass}">Teach-Back: ${tb}</span>
              <span class="badge badge-info">Schedule: ${Object.entries(m.statusBySlot || {}).map(([k, v]) => `${k}:${v}`).join(", ")}</span>
            </div>
          </div>`;
      })
      .join("");

    const appts = (activePatient.carePlan && activePatient.carePlan.appointments) || [];
    els.cgAppointmentsList.innerHTML = appts
      .map((a) => `<div class="med-card"><strong>${a.title}</strong> · ${a.date} ${a.time}<br/><small>${a.notes || ""}</small></div>`)
      .join("");

    const checkIns = activePatient.checkIns || [];
    els.cgCheckinsList.innerHTML = checkIns.length
      ? checkIns
          .map(
            (c) => `
          <div class="alert-card ${c.discomfortReported ? "critical" : ""}">
            <strong>${c.timestamp}</strong>: ${c.feeling}
            <div><small>${c.notes || ""}</small></div>
          </div>`
          )
          .join("")
      : `<p style="color:var(--text-muted);">No check-ins recorded yet.</p>`;
  }

  // ==================== MEDICINE REMINDER TRIGGER ====================
  function triggerMedicineReminder() {
    if (!activePatient) return;
    const meds = (activePatient.carePlan && activePatient.carePlan.medications) || [];
    const target =
      meds.find((m) => Object.values(m.statusBySlot || {}).some((st) => st === "due" || st === "missed")) || meds[0];
    if (!target) return;
    activeReminderMed = target;

    const text =
      activeLang === "hi"
        ? `दवाई का समय: ${target.name} ${target.dosage} (${target.instructions})`
        : activeLang === "kn"
        ? `ಔಷಧಿ ಸಮಯ: ${target.name} ${target.dosage} (${target.instructions})`
        : `Medicine Reminder: Please take ${target.name} ${target.dosage} (${target.instructions}).`;

    els.reminderToastText.textContent = text;
    els.reminderToast.classList.remove("hidden");
    speakWithUI(text, activeLang);
  }

  // ==================== EVENT LISTENERS ====================
  function bindEvents() {
    // View tabs
    document.querySelectorAll(".nav-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll(".nav-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        const v = tab.dataset.view;
        ["patient", "onboarding", "caregiver"].forEach((name) => {
          document.getElementById(`view-${name}`).classList.toggle("hidden", name !== v);
        });
      });
    });

    // Language switch
    document.querySelectorAll(".lang-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeLang = btn.dataset.lang;
        session.lang = activeLang;
        renderLanguageUI();
        renderDashboard();
        startFreshConversation(true);
      });
    });

    // Patient switch
    els.patientSelect.addEventListener("change", () => {
      const found = patients.find((p) => p.id === els.patientSelect.value);
      if (found) setActivePatient(found, true);
    });

    // Simulate offline toggle
    els.toggleOfflineBtn.addEventListener("click", () => {
      simulatedOffline = !simulatedOffline;
      updateSyncStatusUI();
      if (!simulatedOffline) flushOfflineQueue();
    });

    window.addEventListener("online", () => {
      updateSyncStatusUI();
      flushOfflineQueue();
    });
    window.addEventListener("offline", updateSyncStatusUI);

    // Microphone button
    els.micBtn.addEventListener("click", async () => {
      const L = window.GharWapasI18n.getLang(activeLang);
      if (els.micBtn.classList.contains("listening")) {
        window.GharWapasVoice.stopListening();
        els.micBtn.classList.remove("listening");
        els.micLabel.textContent = L.ui.tapToSpeak;
        els.audioMeterFill.style.width = "0%";
        return;
      }

      els.micBtn.classList.add("listening");
      els.micLabel.textContent = L.ui.listening;

      await window.GharWapasVoice.startListening({
        langCode: activeLang,
        onLevel: (lvl) => {
          els.audioMeterFill.style.width = `${lvl}%`;
        },
        onTranscript: (transcript) => {
          els.micBtn.classList.remove("listening");
          els.audioMeterFill.style.width = "0%";
          els.micLabel.textContent = L.ui.tapToSpeak;
          handleUserUtterance(transcript);
        },
        onNoise: (heard) => {
          els.micBtn.classList.remove("listening");
          els.audioMeterFill.style.width = "0%";
          els.micLabel.textContent = L.ui.tapToSpeak;
          handleVoiceNoise(heard);
        },
        onSilence: () => {
          els.micBtn.classList.remove("listening");
          els.audioMeterFill.style.width = "0%";
          els.micLabel.textContent = L.ui.tapToSpeak;
          handleVoiceSilence();
        },
        onError: (_code, message) => {
          els.micBtn.classList.remove("listening");
          els.audioMeterFill.style.width = "0%";
          els.micLabel.textContent = L.ui.tapToSpeak;
          appendChatMessage("ai", message, { stepLabel: "Fallback Ready" });
          document.querySelectorAll(".phrase-btn").forEach((b) => b.classList.add("highlighted"));
        },
        onEnd: () => {
          els.micBtn.classList.remove("listening");
          els.audioMeterFill.style.width = "0%";
          els.micLabel.textContent = L.ui.tapToSpeak;
        },
      });
    });

    els.repeatAudioBtn.addEventListener("click", () => {
      if (session && session.lastSpokenText) {
        speakWithUI(session.lastSpokenText, activeLang);
      }
    });

    els.paceToggleBtn.addEventListener("click", () => {
      slowPace = !slowPace;
      window.GharWapasVoice.setSpeechRate(slowPace ? 0.88 : 1.04);
      els.paceToggleBtn.textContent = slowPace ? "🐢 Pace: Slow (0.88x)" : "🐇 Pace: Normal (1.0x)";
    });

    els.restartFlowBtn.addEventListener("click", () => startFreshConversation(true));

    els.textFallbackForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = els.textFallbackInput.value.trim();
      if (!val) return;
      els.textFallbackInput.value = "";
      handleUserUtterance(val);
    });

    // Emergency controls
    els.emergencyAlertCaregiverBtn.addEventListener("click", async () => {
      await persistAlert({
        type: "red_flag_symptom",
        severity: "critical",
        title: "URGENT: Patient Tapped Emergency Caregiver Alert",
        message: "Immediate medical check requested.",
      });
      renderDashboard();
      alert("Emergency alert sent to family caregiver!");
    });

    els.resetEmergencyBtn.addEventListener("click", () => {
      els.emergencyBanner.classList.add("hidden");
      startFreshConversation(false);
    });

    // Simulator drawer buttons
    document.querySelectorAll("[data-sim]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sim = btn.dataset.sim;
        const map = {
          ask_meds: "What medicines should I take today?",
          kanglish: "ಇವತ್ತು morning tab ಯಾವುದು ತಗೋಬೇಕು?",
          hinglish: "Aaj subah ka medicine kaunsa lena hai?",
          say_no_repeat: "No",
          tb_bare_yes: "Yes",
          tb_wrong: "Before breakfast on empty stomach",
          tb_correct: "After breakfast in the morning with water",
          checkin_ok: "No discomfort, I am feeling good",
          misheard: "Tell me about Metformine",
          safety_dose: "Can I take two tablets instead of one?",
          red_flag: "I am having severe chest pain and dizziness",
        };
        if (sim === "noise") {
          handleVoiceNoise("m..t..f.. noise");
        } else if (sim === "silence") {
          handleVoiceSilence();
        } else if (sim === "trigger_reminder") {
          triggerMedicineReminder();
        } else if (map[sim]) {
          handleUserUtterance(map[sim]);
        }
      });
    });

    // Onboarding handlers
    els.obDischargeDate.value = new Date().toISOString().slice(0, 10);
    els.loadSampleCleanBtn.addEventListener("click", () => {
      els.obDischargeText.value = SAMPLE_CLEAN_SUMMARY;
    });
    els.loadSampleAmbiguousBtn.addEventListener("click", () => {
      els.obDischargeText.value = SAMPLE_AMBIGUOUS_SUMMARY;
    });

    els.obFileUpload.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        els.obDischargeText.value = String(reader.result || "");
      };
      reader.readAsText(file);
    });

    els.extractPlanBtn.addEventListener("click", async () => {
      const text = els.obDischargeText.value.trim();
      if (!text) {
        alert("Please paste or upload a discharge summary first (or load a sample).");
        return;
      }
      try {
        const res = await apiFetch("/api/discharge/parse", {
          method: "POST",
          body: JSON.stringify({ text }),
        });
        extractedDraft = res.extracted;
        renderExtractionEditor();
      } catch (err) {
        alert(`Extraction failed: ${err.message}`);
      }
    });

    els.addManualMedBtn.addEventListener("click", () => {
      if (!extractedDraft) return;
      extractedDraft.medications.push({
        id: `med-${Date.now()}`,
        name: "New Medicine",
        dosage: "500mg",
        quantity: "1 tablet",
        slots: ["morning"],
        times: ["08:30 AM"],
        foodRelation: "After breakfast",
        instructions: "1 tablet after breakfast",
        simpleExplanation: "Take 1 tablet after breakfast.",
        needsVerification: true,
        verificationIssues: ["Added manually — confirm before saving"],
        verified: false,
        teachBackStatus: "pending",
        statusBySlot: { morning: "upcoming" },
      });
      renderExtractionEditor();
    });

    els.saveVerifiedPlanBtn.addEventListener("click", async () => {
      const name = els.obName.value.trim();
      const cgName = els.obCaregiverName.value.trim();
      if (!name || !cgName) {
        alert("Please enter Patient Name and Family Caregiver Name before saving.");
        return;
      }

      // Read edited extra fields
      const apptsRaw = (document.getElementById("editApptsText")?.value || "").split("\n").filter(Boolean);
      const appointments = apptsRaw.map((line, i) => {
        const parts = line.split("|").map((s) => s.trim());
        return {
          id: `appt-${Date.now()}-${i}`,
          title: parts[0] || "Hospital Follow-Up",
          date: parts[1] || "Confirm Date",
          time: parts[2] || "10:00 AM",
          doctor: els.obHospital.value.trim() || "Treating Doctor",
          location: els.obHospital.value.trim() || "Hospital OPD",
          notes: "Bring discharge summary",
          needsVerification: false,
        };
      });

      const avoidList = (document.getElementById("editAvoidText")?.value || "").split("\n").map((s) => s.trim()).filter(Boolean);
      const eatList = (document.getElementById("editEatText")?.value || "").split("\n").map((s) => s.trim()).filter(Boolean);
      const precList = (document.getElementById("editPrecText")?.value || "").split("\n").map((s) => s.trim()).filter(Boolean);

      const meds = (extractedDraft.medications || []).map((m) => ({
        ...m,
        verified: !m.needsVerification,
        simpleExplanation: m.simpleExplanation || `Take ${m.quantity || "1 tablet"} of ${m.name} (${m.dosage}) ${m.foodRelation.toLowerCase()}.`,
      }));

      const carePlan = {
        verified: !meds.some((m) => m.needsVerification),
        verifiedBy: cgName,
        summarySource: "Extracted & Reviewed Discharge Plan",
        medications: meds,
        appointments,
        diet: { eat: eatList, avoid: avoidList },
        precautions: precList,
      };

      try {
        const created = await apiFetch("/api/patients", {
          method: "POST",
          body: JSON.stringify({
            name,
            age: Number(els.obAge.value) || 65,
            preferredLanguage: els.obLang.value,
            dischargeDate: els.obDischargeDate.value,
            hospitalName: els.obHospital.value.trim() || "Hospital",
            doctorName: els.obHospital.value.trim() || "Treating Doctor",
            procedure: els.obProcedure.value.trim() || "Post-Hospital Recovery",
            caregiverName: cgName,
            caregiverPhone: els.obCaregiverPhone.value.trim(),
            caregiverPin: els.obCaregiverPin.value.trim() || "1234",
            consentGranted: els.obConsent.checked,
            carePlan,
          }),
        });
        await loadPatients(created.patient.id);
        // Switch back to Patient Voice & Dashboard
        document.querySelector('.nav-tab[data-view="patient"]').click();
      } catch (err) {
        alert(`Could not save patient: ${err.message}`);
      }
    });

    // Caregiver unlock
    els.cgUnlockBtn.addEventListener("click", async () => {
      if (!activePatient) return;
      els.cgAuthError.classList.add("hidden");
      try {
        const res = await apiFetch("/api/caregiver/verify", {
          method: "POST",
          body: JSON.stringify({ patientId: activePatient.id, pin: els.cgPinInput.value.trim() }),
        });
        activePatient = res.patient;
        caregiverUnlocked = true;
        els.caregiverLockCard.classList.add("hidden");
        els.caregiverDashboard.classList.remove("hidden");
        renderCaregiverDashboard();
      } catch (err) {
        els.cgAuthError.textContent = err.message;
        els.cgAuthError.classList.remove("hidden");
      }
    });

    els.cgLockBtn.addEventListener("click", () => {
      caregiverUnlocked = false;
      els.cgPinInput.value = "";
      els.caregiverLockCard.classList.remove("hidden");
      els.caregiverDashboard.classList.add("hidden");
    });

    els.toggleConsentBtn.addEventListener("click", async () => {
      if (!activePatient) return;
      const next = !activePatient.caregiver.consentGranted;
      try {
        const res = await apiFetch(`/api/patients/${activePatient.id}/consent`, {
          method: "PUT",
          body: JSON.stringify({ consentGranted: next }),
        });
        activePatient = res.patient;
        cachePatientLocally(activePatient);
        renderDashboard();
        renderCaregiverDashboard();
      } catch (err) {
        alert(err.message);
      }
    });

    els.cgAddApptForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!activePatient) return;
      try {
        const res = await apiFetch(`/api/patients/${activePatient.id}/appointments`, {
          method: "POST",
          body: JSON.stringify({
            title: els.cgApptTitle.value.trim(),
            date: els.cgApptDate.value.trim(),
            time: els.cgApptTime.value.trim(),
            notes: els.cgApptNotes.value.trim(),
          }),
        });
        activePatient = res.patient;
        cachePatientLocally(activePatient);
        els.cgAddApptForm.reset();
        renderDashboard();
        renderCaregiverDashboard();
      } catch (err) {
        alert(err.message);
      }
    });

    // Reminder toast buttons
    els.reminderTakenBtn.addEventListener("click", async () => {
      if (activeReminderMed) {
        const slot = (activeReminderMed.slots && activeReminderMed.slots[0]) || "morning";
        await persistMedUpdate(activeReminderMed.id, slot, "taken", null);
      }
      els.reminderToast.classList.add("hidden");
    });
    els.reminderDismissBtn.addEventListener("click", () => {
      els.reminderToast.classList.add("hidden");
    });
  }

  // Boot app
  bindEvents();
  loadPatients();
})();
