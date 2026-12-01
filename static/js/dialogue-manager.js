/**
 * GharWapas Conversation State Machine & Verified Care-Plan Responder.
 * Enforces the 9-step voice flow, teach-back comprehension check,
 * red-flag urgent-care interruption, and strict verified-only grounding.
 */
window.GharWapasDialogue = (() => {
  const STATES = {
    GREETING: "greeting",
    AWAITING_REPEAT: "awaiting_repeat",
    AWAITING_TEACHBACK: "awaiting_teachback",
    AWAITING_RECOVERY_CHECKIN: "awaiting_recovery_checkin",
    AWAITING_ENTITY_CONFIRM: "awaiting_entity_confirm",
    URGENT_HALTED: "urgent_halted",
    IDLE: "idle",
  };

  function createSession(lang = "kn") {
    return {
      state: STATES.GREETING,
      lang,
      lastSpokenText: "",
      lastExplainedMeds: [],
      teachBackTargetMed: null,
      teachBackAttempts: 0,
      pendingEntityGuess: null,
      lastIntent: null,
      transcript: [],
    };
  }

  function formatMedLine(med, lang) {
    const slotText = (med.times || med.slots || []).join(" & ");
    if (med.needsVerification) {
      return lang === "hi"
        ? `${med.name}: सत्यापन बाकी है — कृपया परिवार या डॉक्टर से पूछें।`
        : lang === "kn"
        ? `${med.name}: ಪರಿಶೀಲನೆ ಬಾಕಿ ಇದೆ — ದಯವಿಟ್ಟು ಕುಟುಂಬದವರು ಅಥವಾ ವೈದ್ಯರನ್ನು ಕೇಳಿ.`
        : `${med.name}: Needs caregiver verification before taking.`;
    }
    if (lang === "hi") {
      return `${med.name} ${med.dosage} — ${med.quantity}, ${slotText} (${med.foodRelation})। निर्देश: ${med.instructions}।`;
    }
    if (lang === "kn") {
      return `${med.name} ${med.dosage} — ${med.quantity}, ${slotText} (${med.foodRelation}). ಸೂಚನೆ: ${med.instructions}.`;
    }
    return `${med.name} ${med.dosage} — ${med.quantity} at ${slotText} (${med.foodRelation}). Instructions: ${med.instructions}.`;
  }

  function buildGreeting(session, patient) {
    const L = window.GharWapasI18n.getLang(session.lang);
    const text = L.prompts.greeting;
    session.state = STATES.GREETING;
    session.lastSpokenText = text;
    return {
      reply: text,
      stepLabel: "Step 1 · Greeting",
      actions: [],
    };
  }

  function _pickTeachBackMed(meds) {
    const verifiedMeds = meds.filter((m) => !m.needsVerification);
    if (!verifiedMeds.length) return null;
    return verifiedMeds.find((m) => m.teachBackStatus !== "verified") || verifiedMeds[0];
  }

  function _replyTodaysMeds(session, patient, lang) {
    const L = window.GharWapasI18n.getLang(lang);
    const meds = (patient.carePlan && patient.carePlan.medications) || [];
    const verifiedAt = (patient.carePlan && patient.carePlan.lastVerifiedAt) || "Not verified";

    if (!meds.length) {
      const emptyMsg =
        lang === "hi"
          ? "आपके सत्यापित केयर प्लान में अभी कोई दवाई दर्ज नहीं है। कृपया परिवार या डॉक्टर से जुड़ें।"
          : lang === "kn"
          ? "ನಿಮ್ಮ ಪರಿಶೀಲಿಸಿದ ಆರೈಕೆ ಯೋಜನೆಯಲ್ಲಿ ಯಾವುದೇ ಔಷಧಿ ದಾಖಲಾಗಿಲ್ಲ. ದಯವಿಟ್ಟು ಕುಟುಂಬದವರನ್ನು ಕೇಳಿ."
          : "No verified medicines are recorded yet in your care plan. Please ask your caregiver to confirm.";
      session.lastSpokenText = emptyMsg;
      return { reply: emptyMsg, stepLabel: "Step 3 · Verified Plan Check", actions: [] };
    }

    const lines = meds.map((m, idx) => `${idx + 1}. ${formatMedLine(m, lang)}`);
    const unverifiedCount = meds.filter((m) => m.needsVerification).length;
    let header =
      lang === "hi"
        ? `आपके सत्यापित केयर प्लान (सत्यापन: ${verifiedAt}) के अनुसार आज की दवाइयाँ हैं:\n`
        : lang === "kn"
        ? `ನಿಮ್ಮ ಪರಿಶೀಲಿಸಿದ ಆರೈಕೆ ಯೋಜನೆ (ಪರಿಶೀಲನೆ: ${verifiedAt}) ಪ್ರಕಾರ ಇಂದಿನ ಔಷಧಿಗಳು:\n`
        : `From your verified discharge plan (last verified ${verifiedAt}), here are today's medicines:\n`;

    if (unverifiedCount > 0) {
      header +=
        lang === "hi"
          ? `⚠️ ${unverifiedCount} दवाई में जानकारी अधूरी है — मैं अंदाज़ा नहीं लगाऊँगा।\n`
          : lang === "kn"
          ? `⚠️ ${unverifiedCount} ಔಷಧಿ ವಿವರ ಅಪೂರ್ಣವಾಗಿದೆ — ನಾನು ಊಹಿಸಿ ಹೇಳುವುದಿಲ್ಲ.\n`
          : `⚠️ ${unverifiedCount} item(s) still require caregiver verification.\n`;
    }

    const body = header + lines.join("\n") + "\n\n" + L.prompts.repeatQuestion;
    session.state = STATES.AWAITING_REPEAT;
    session.lastExplainedMeds = meds;
    session.teachBackTargetMed = _pickTeachBackMed(meds);
    session.teachBackAttempts = 0;
    session.lastSpokenText = body;

    return {
      reply: body,
      stepLabel: "Step 3–4 · Verified Medicines & Repeat Offer",
      actions: [],
    };
  }

  function _startTeachBack(session, lang) {
    const L = window.GharWapasI18n.getLang(lang);
    const med = session.teachBackTargetMed;
    if (!med) {
      session.state = STATES.AWAITING_RECOVERY_CHECKIN;
      session.lastSpokenText = L.prompts.recoveryQuestion;
      return {
        reply: L.prompts.recoveryQuestion,
        stepLabel: "Step 7 · Daily Recovery Check-In",
        actions: [],
      };
    }
    const medSummary =
      lang === "hi"
        ? `${med.name} ${med.dosage} (${med.instructions})`
        : lang === "kn"
        ? `${med.name} ${med.dosage} (${med.instructions})`
        : `${med.name} ${med.dosage} (${med.instructions})`;
    const prompt = L.prompts.teachBackIntro(medSummary);
    session.state = STATES.AWAITING_TEACHBACK;
    session.lastSpokenText = prompt;
    return {
      reply: prompt,
      stepLabel: "Step 5 · Teach-Back Check",
      highlightTeachBack: med.id,
      actions: [],
    };
  }

  function processTurn(session, userText, patient, meta = {}) {
    const NLU = window.GharWapasNLU;
    const TeachBack = window.GharWapasTeachBack;
    const I18n = window.GharWapasI18n;

    // 1. Detect language & code-switching (keep user's selected UI language unless clear switch)
    const { detectedLang, codeSwitched } = NLU.detectLanguageAndMix(userText, session.lang);
    const activeLang = session.lang; // Spoken reply stays in patient's chosen comfortable language
    const L = I18n.getLang(activeLang);
    const meds = (patient.carePlan && patient.carePlan.medications) || [];

    // 2. Always check RED-FLAG symptoms FIRST regardless of current state!
    const redFlags = NLU.detectRedFlags(userText);
    if (redFlags.length > 0) {
      session.state = STATES.URGENT_HALTED;
      session.lastSpokenText = L.prompts.urgentCare;
      return {
        reply: L.prompts.urgentCare,
        detectedLang,
        codeSwitched,
        intent: "emergency_red_flag",
        stepLabel: "Step 8 · URGENT CARE STOP",
        urgentEmergency: true,
        redFlags,
        actions: [
          {
            type: "save_checkin",
            payload: {
              feeling: "Urgent symptoms reported",
              discomfortReported: true,
              symptoms: redFlags,
              teachBackPassed: false,
              notes: userText,
            },
          },
          {
            type: "create_alert",
            payload: {
              type: "red_flag_symptom",
              severity: "critical",
              title: `Urgent Symptom: ${redFlags.join(", ")}`,
              message: `Patient said: "${userText}". Routine voice flow halted.`,
            },
          },
        ],
      };
    }

    // 3. Safety guardrail check (dosage change / prescribing / diagnosing)
    if (NLU.isSafetyBlocked(userText)) {
      session.lastSpokenText = L.prompts.safetyRefusal;
      return {
        reply: L.prompts.safetyRefusal,
        detectedLang,
        codeSwitched,
        intent: "safety_refusal",
        stepLabel: "Safety Guardrail",
        actions: [],
      };
    }

    // 4. Handle pending ambiguous medicine confirmation
    if (session.state === STATES.AWAITING_ENTITY_CONFIRM && session.pendingEntityGuess) {
      if (NLU.isBareAffirmation(userText)) {
        const med = session.pendingEntityGuess;
        session.pendingEntityGuess = null;
        session.teachBackTargetMed = med;
        session.teachBackAttempts = 0;
        const txt = `${formatMedLine(med, activeLang)}\n\n${L.prompts.repeatQuestion}`;
        session.state = STATES.AWAITING_REPEAT;
        session.lastSpokenText = txt;
        return {
          reply: txt,
          detectedLang,
          codeSwitched,
          intent: "confirmed_medicine",
          stepLabel: "Step 3–4 · Confirmed Medicine",
          actions: [],
        };
      }
      session.pendingEntityGuess = null;
      session.state = STATES.IDLE;
      // Continue classifying current utterance normally
    }

    // 5. Handle Step 4: "Would you like me to repeat that?"
    if (session.state === STATES.AWAITING_REPEAT) {
      const intentRes = NLU.classifyIntent(userText, meds);
      if (intentRes.intent === "repeat_request" || NLU.isBareAffirmation(userText)) {
        const repeatText = `${session.lastExplainedMeds.map((m, i) => `${i + 1}. ${formatMedLine(m, activeLang)}`).join("\n")}\n\n${L.prompts.teachBackIntro(
          session.teachBackTargetMed ? `${session.teachBackTargetMed.name} ${session.teachBackTargetMed.dosage}` : ""
        )}`;
        session.state = STATES.AWAITING_TEACHBACK;
        session.lastSpokenText = repeatText;
        return {
          reply: repeatText,
          detectedLang,
          codeSwitched,
          intent: "repeat_then_teachback",
          stepLabel: "Step 4–5 · Repeated Slower + Teach-Back",
          actions: [],
        };
      }
      if (NLU.isNegation(userText) || intentRes.intent === "feeling_good") {
        const tb = _startTeachBack(session, activeLang);
        return { ...tb, detectedLang, codeSwitched, intent: "start_teachback" };
      }
      // What if the patient immediately repeated the instruction in their own words? Evaluate teach-back!
      if (session.teachBackTargetMed) {
        const evalRes = TeachBack.evaluate(userText, session.teachBackTargetMed, session.teachBackAttempts);
        if (evalRes.understood) {
          session.state = STATES.AWAITING_RECOVERY_CHECKIN;
          const reply = `${L.prompts.teachBackSuccess}\n\n${L.prompts.recoveryQuestion}`;
          session.lastSpokenText = reply;
          return {
            reply,
            detectedLang,
            codeSwitched,
            intent: "teachback_passed",
            stepLabel: "Step 6–7 · Teach-Back Verified → Recovery Check",
            actions: [
              {
                type: "update_teachback",
                payload: { medId: session.teachBackTargetMed.id, teachBackStatus: "verified" },
              },
            ],
          };
        }
      }
      // Otherwise proceed to explicit teach-back prompt if they didn't ask another direct question
      if (intentRes.intent === "unknown") {
        const tb = _startTeachBack(session, activeLang);
        return { ...tb, detectedLang, codeSwitched, intent: "start_teachback" };
      }
    }

    // 6. Handle Step 5–6: Teach-Back evaluation
    if (session.state === STATES.AWAITING_TEACHBACK && session.teachBackTargetMed) {
      const med = session.teachBackTargetMed;
      const evalRes = TeachBack.evaluate(userText, med, session.teachBackAttempts);
      if (evalRes.outcome !== "bare_affirmation") {
        session.teachBackAttempts += 1;
      } else {
        session.bareYesCount = (session.bareYesCount || 0) + 1;
      }

      if (evalRes.outcome === "understood") {
        session.state = STATES.AWAITING_RECOVERY_CHECKIN;
        const reply = `${L.prompts.teachBackSuccess}\n\n${L.prompts.recoveryQuestion}`;
        session.lastSpokenText = reply;
        return {
          reply,
          detectedLang,
          codeSwitched,
          intent: "teachback_passed",
          teachBackOutcome: evalRes,
          stepLabel: "Step 6–7 · Teach-Back Verified → Check-In",
          actions: [
            {
              type: "update_teachback",
              payload: { medId: med.id, teachBackStatus: "verified" },
            },
          ],
        };
      }

      if (evalRes.outcome === "bare_affirmation" && session.teachBackAttempts === 0 && (session.bareYesCount || 0) < 2) {
        session.lastSpokenText = L.prompts.teachBackBareYes;
        return {
          reply: L.prompts.teachBackBareYes,
          detectedLang,
          codeSwitched,
          intent: "teachback_bare_yes",
          teachBackOutcome: evalRes,
          stepLabel: "Step 6 · Teach-Back Clarification (Yes Not Accepted)",
          actions: [],
        };
      }

      if (evalRes.outcome === "misunderstood") {
        const reply = L.prompts.teachBackWrong(med.simpleExplanation || formatMedLine(med, activeLang));
        session.lastSpokenText = reply;
        return {
          reply,
          detectedLang,
          codeSwitched,
          intent: "teachback_retry",
          teachBackOutcome: evalRes,
          stepLabel: "Step 6 · Simpler Explanation + Retry",
          actions: [
            {
              type: "update_teachback",
              payload: { medId: med.id, teachBackStatus: "needs_clarification" },
            },
          ],
        };
      }

      // escalate_caregiver
      session.state = STATES.AWAITING_RECOVERY_CHECKIN;
      const reply = `${L.prompts.teachBackEscalate}\n\n${L.prompts.recoveryQuestion}`;
      session.lastSpokenText = reply;
      return {
        reply,
        detectedLang,
        codeSwitched,
        intent: "teachback_escalate",
        teachBackOutcome: evalRes,
        stepLabel: "Step 6–7 · Caregiver Assistance Requested",
        actions: [
          {
            type: "update_teachback",
            payload: { medId: med.id, teachBackStatus: "caregiver_help" },
          },
          {
            type: "create_alert",
            payload: {
              type: "teachback_confusion",
              severity: "warning",
              title: `Teach-Back Help Needed: ${med.name}`,
              message: `Patient had repeated difficulty explaining when to take ${med.name} (${med.foodRelation}). Please call and explain gently.`,
            },
          },
        ],
      };
    }

    // 7. Handle Step 7–9: Daily recovery check-in
    if (session.state === STATES.AWAITING_RECOVERY_CHECKIN) {
      const intentRes = NLU.classifyIntent(userText, meds);
      if (intentRes.intent === "negation" || intentRes.intent === "feeling_good" || NLU.isBareAffirmation(userText)) {
        session.state = STATES.IDLE;
        session.lastSpokenText = L.prompts.checkinSavedComfort;
        return {
          reply: L.prompts.checkinSavedComfort,
          detectedLang,
          codeSwitched,
          intent: "checkin_saved",
          stepLabel: "Step 9 · Check-In Saved",
          actions: [
            {
              type: "save_checkin",
              payload: {
                feeling: "Comfortable, no unusual discomfort",
                discomfortReported: false,
                symptoms: [],
                teachBackPassed: true,
                notes: `Voice check-in response: "${userText}"`,
              },
            },
          ],
        };
      }
      if (intentRes.intent === "feeling_discomfort") {
        session.state = STATES.IDLE;
        const mildMsg =
          activeLang === "hi"
            ? "मैंने आपकी हल्की तकलीफ नोट कर ली है और परिवार के देखभालकर्ता को सूचित किया है। अगर दर्द बढ़े तो तुरंत डॉक्टर से संपर्क करें।"
            : activeLang === "kn"
            ? "ನಿಮ್ಮ ಸಣ್ಣ ಅಸ್ವಸ್ಥತೆಯನ್ನು ನಾನು ದಾಖಲಿಸಿದ್ದೇನೆ ಮತ್ತು ಕುಟುಂಬ ಸಹಾಯಕರಿಗೆ ತಿಳಿಸಿದ್ದೇನೆ. ನೋವು ಹೆಚ್ಚಾದರೆ ತಕ್ಷಣ ವೈದ್ಯರನ್ನು ಸಂಪರ್ಕಿಸಿ."
            : "I have noted your mild discomfort and informed your caregiver. If it worsens at all, please contact your doctor right away.";
        session.lastSpokenText = mildMsg;
        return {
          reply: mildMsg,
          detectedLang,
          codeSwitched,
          intent: "checkin_mild_discomfort",
          stepLabel: "Step 9 · Discomfort Logged & Caregiver Notified",
          actions: [
            {
              type: "save_checkin",
              payload: {
                feeling: "Mild discomfort reported",
                discomfortReported: false,
                symptoms: [userText],
                teachBackPassed: true,
                notes: userText,
              },
            },
            {
              type: "create_alert",
              payload: {
                type: "mild_discomfort",
                severity: "warning",
                title: "Mild Discomfort Reported in Check-In",
                message: `Patient said: "${userText}". Please check in on them.`,
              },
            },
          ],
        };
      }
    }

    // 8. General Intent Classification (Step 2 & Dashboard Q&A)
    const classified = NLU.classifyIntent(userText, meds);

    // Handle borderline fuzzy medicine match — NEVER silently guess!
    if (classified.medMatch && classified.medMatch.needsConfirmation) {
      session.state = STATES.AWAITING_ENTITY_CONFIRM;
      session.pendingEntityGuess = classified.medMatch.match;
      const confirmMsg = L.prompts.confirmEntity(`${classified.medMatch.match.name} ${classified.medMatch.match.dosage}`);
      session.lastSpokenText = confirmMsg;
      return {
        reply: confirmMsg,
        detectedLang,
        codeSwitched,
        intent: "confirm_medicine",
        stepLabel: "Voice Safety · Confirming Medicine Name",
        actions: [],
      };
    }

    switch (classified.intent) {
      case "todays_medicines": {
        if (classified.medMatch && classified.medMatch.match) {
          const med = classified.medMatch.match;
          const reply = `${formatMedLine(med, activeLang)}\n\n${L.prompts.repeatQuestion}`;
          session.state = STATES.AWAITING_REPEAT;
          session.lastExplainedMeds = [med];
          session.teachBackTargetMed = med;
          session.teachBackAttempts = 0;
          session.lastSpokenText = reply;
          return {
            reply,
            detectedLang,
            codeSwitched,
            intent: "single_medicine_detail",
            stepLabel: "Step 3–4 · Medicine Details",
            actions: [],
          };
        }
        const res = _replyTodaysMeds(session, patient, activeLang);
        return { ...res, detectedLang, codeSwitched, intent: "todays_medicines" };
      }

      case "missed_medicines": {
        const missed = [];
        const due = [];
        for (const m of meds) {
          const statusMap = m.statusBySlot || {};
          for (const [slot, st] of Object.entries(statusMap)) {
            if (st === "missed") missed.push(`${m.name} (${slot})`);
            if (st === "due") due.push(`${m.name} (${slot})`);
          }
        }
        let reply = "";
        if (missed.length > 0) {
          reply =
            activeLang === "hi"
              ? `हाँ, यह दवाई छूटी हुई दिख रही है: ${missed.join(", ")}। कृपया खुद से डबल डोज़ न लें — डॉक्टर या परिवार से पूछकर ही लें।`
              : activeLang === "kn"
              ? `ಹೌದು, ಈ ಔಷಧಿ ಬಾಕಿ ಇದೆ: ${missed.join(", ")}. ದಯವಿಟ್ಟು ಎರಡು ಮಾತ್ರೆ ಒಟ್ಟಿಗೆ ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ — ವೈದ್ಯರು ಅಥವಾ ಕುಟುಂಬದವರನ್ನು ಕೇಳಿ.`
              : `Yes, you have a missed dose recorded: ${missed.join(", ")}. Never take a double dose on your own — check with your caregiver or doctor before taking it late.`;
        } else if (due.length > 0) {
          reply =
            activeLang === "hi"
              ? `अभी कोई छूटी दवाई नहीं है, लेकिन यह समय अभी बाकी है: ${due.join(", ")}।`
              : activeLang === "kn"
              ? `ಯಾವುದೇ ಔಷಧಿ ಮರೆತಿಲ್ಲ, ಆದರೆ ಈಗ ತೆಗೆದುಕೊಳ್ಳಬೇಕಾದದ್ದು: ${due.join(", ")}.`
              : `No missed medicines so far, though ${due.join(", ")} is due now.`;
        } else {
          reply =
            activeLang === "hi"
              ? "बहुत अच्छा! अभी तक आपकी कोई दवाई नहीं छूटी है।"
              : activeLang === "kn"
              ? "ತುಂಬಾ ಒಳ್ಳೆಯದು! ಇಲ್ಲಿಯವರೆಗೆ ಯಾವುದೇ ಔಷಧಿ ತಪ್ಪಿಲ್ಲ."
              : "Great job! You have not missed any medicines today.";
        }
        session.lastSpokenText = reply;
        return {
          reply,
          detectedLang,
          codeSwitched,
          intent: "missed_medicines",
          stepLabel: "Verified Schedule Check",
          actions: [],
        };
      }

      case "next_appointment": {
        const appts = (patient.carePlan && patient.carePlan.appointments) || [];
        if (!appts.length) {
          const msg =
            activeLang === "hi"
              ? "अभी कोई आगामी अस्पताल अपॉइंटमेंट दर्ज नहीं है।"
              : activeLang === "kn"
              ? "ಮುಂದಿನ ಆಸ್ಪತ್ರೆ ಭೇಟಿ ಇನ್ನೂ ದಾಖಲಾಗಿಲ್ಲ."
              : "No upcoming hospital appointments are currently recorded.";
          session.lastSpokenText = msg;
          return { reply: msg, detectedLang, codeSwitched, intent: "next_appointment", stepLabel: "Appointment Check", actions: [] };
        }
        const a = appts[0];
        const msg =
          activeLang === "hi"
            ? `आपकी अगली विज़िट ${a.date} को ${a.time} पर ${a.doctor} (${a.location}) के साथ है। नोट: ${a.notes}`
            : activeLang === "kn"
            ? `ನಿಮ್ಮ ಮುಂದಿನ ಆಸ್ಪತ್ರೆ ಭೇಟಿ ${a.date} ರಂದು ${a.time} ಕ್ಕೆ ${a.doctor} (${a.location}) ಅವರೊಂದಿಗೆ ಇದೆ. ಸೂಚನೆ: ${a.notes}`
            : `Your next hospital appointment is "${a.title}" on ${a.date} at ${a.time} with ${a.doctor} at ${a.location}. Note: ${a.notes}`;
        session.lastSpokenText = msg;
        return { reply: msg, detectedLang, codeSwitched, intent: "next_appointment", stepLabel: "Verified Appointment", actions: [] };
      }

      case "food_avoid": {
        const diet = (patient.carePlan && patient.carePlan.diet) || { eat: [], avoid: [] };
        const avoidList = (diet.avoid || []).join("; ");
        const eatList = (diet.eat || []).slice(0, 2).join("; ");
        const msg =
          activeLang === "hi"
            ? `इनसे बचें: ${avoidList}। आप यह खा सकते हैं: ${eatList}।`
            : activeLang === "kn"
            ? `ದಯವಿಟ್ಟು ಇವುಗಳನ್ನು ತಪ್ಪಿಸಿ: ${avoidList}. ಇವುಗಳನ್ನು ಸೇವಿಸಬಹುದು: ${eatList}.`
            : `According to your verified diet plan, avoid: ${avoidList}. Recommended foods: ${eatList}.`;
        session.lastSpokenText = msg;
        return { reply: msg, detectedLang, codeSwitched, intent: "food_avoid", stepLabel: "Verified Diet Guidance", actions: [] };
      }

      case "precautions": {
        const precs = (patient.carePlan && patient.carePlan.precautions) || [];
        const msg =
          activeLang === "hi"
            ? `सर्जरी/डिस्चार्ज के बाद मुख्य सावधानियाँ: ${precs.join(" ")}`
            : activeLang === "kn"
            ? `ಚೇತರಿಕೆಗಾಗಿ ಮುಖ್ಯ ಜಾಗ್ರತೆಗಳು: ${precs.join(" ")}`
            : `Verified recovery precautions: ${precs.join(" ")}`;
        session.lastSpokenText = msg;
        return { reply: msg, detectedLang, codeSwitched, intent: "precautions", stepLabel: "Verified Precautions", actions: [] };
      }

      case "mark_taken": {
        let target = classified.medMatch && classified.medMatch.match;
        if (!target) {
          target = meds.find((m) => Object.values(m.statusBySlot || {}).includes("due")) || meds[0];
        }
        if (!target) {
          const msg = "No medicine found in your schedule to mark.";
          session.lastSpokenText = msg;
          return { reply: msg, detectedLang, codeSwitched, intent: "mark_taken", actions: [] };
        }
        const dueSlot =
          Object.keys(target.statusBySlot || {}).find((s) => target.statusBySlot[s] === "due") ||
          (target.slots && target.slots[0]) ||
          "morning";
        const msg =
          activeLang === "hi"
            ? `बहुत अच्छा! मैंने ${target.name} (${dueSlot}) को 'ली गई' के रूप में दर्ज कर दिया है।`
            : activeLang === "kn"
            ? `ಒಳ್ಳೆಯದು! ${target.name} (${dueSlot}) ತೆಗೆದುಕೊಂಡಿದ್ದೀರಿ ಎಂದು ದಾಖಲಿಸಿದ್ದೇನೆ.`
            : `Recorded! I have marked ${target.name} (${dueSlot}) as taken.`;
        session.lastSpokenText = msg;
        return {
          reply: msg,
          detectedLang,
          codeSwitched,
          intent: "mark_taken",
          stepLabel: "Dose Recorded",
          actions: [{ type: "mark_med", payload: { medId: target.id, slot: dueSlot, status: "taken" } }],
        };
      }

      case "call_caregiver": {
        const msg = L.prompts.caregiverNotified;
        session.lastSpokenText = msg;
        return {
          reply: msg,
          detectedLang,
          codeSwitched,
          intent: "call_caregiver",
          stepLabel: "Caregiver Notified",
          actions: [
            {
              type: "create_alert",
              payload: {
                type: "caregiver_help",
                severity: "warning",
                title: "Voice Request: Patient Asked for Caregiver",
                message: `Patient spoke: "${userText}"`,
              },
            },
          ],
        };
      }

      case "repeat_request": {
        const msg = session.lastSpokenText || L.prompts.greeting;
        return { reply: msg, detectedLang, codeSwitched, intent: "repeat_last", stepLabel: "Repeated Audio", actions: [] };
      }

      case "feeling_good": {
        const msg =
          activeLang === "hi"
            ? "यह सुनकर अच्छा लगा! क्या आप आज की दवाइयों, खाने या अगले अपॉइंटमेंट के बारे में पूछना चाहेंगे?"
            : activeLang === "kn"
            ? "ತುಂಬಾ ಸಂತೋಷ! ಇಂದಿನ ಔಷಧಿಗಳು, ಆಹಾರ ಅಥವಾ ಮುಂದಿನ ಆಸ್ಪತ್ರೆ ಭೇಟಿಯ ಬಗ್ಗೆ ಕೇಳಲು ಬಯಸುವಿರಾ?"
            : "Glad to hear that! Would you like to check today's medicines, missed doses, or your next hospital appointment?";
        session.lastSpokenText = msg;
        return { reply: msg, detectedLang, codeSwitched, intent: "feeling_good", stepLabel: "Step 1 → Ready for Query", actions: [] };
      }

      default: {
        const fallback =
          activeLang === "hi"
            ? "मैं आपकी आज की दवाइयों, छूटी हुई दवाइयों, खाने के परहेज या अस्पताल विज़िट में मदद कर सकता हूँ। कृपया पूछें — जैसे 'आज कौन सी दवाई लेनी है?'"
            : activeLang === "kn"
            ? "ನಾನು ಇಂದಿನ ಔಷಧಿಗಳು, ಮರೆತ ಮಾತ್ರೆಗಳು, ಆಹಾರ ಜಾಗ್ರತೆ ಅಥವಾ ಆಸ್ಪತ್ರೆ ಭೇಟಿ ಬಗ್ಗೆ ಸಹಾಯ ಮಾಡಬಲ್ಲೆ. ಉದಾಹರಣೆಗೆ 'ಇವತ್ತು ಯಾವ ಮಾತ್ರೆ ತಗೋಬೇಕು?' ಎಂದು ಕೇಳಿ."
            : "I can help with your verified medicines, missed doses, next hospital visit, diet, or surgery precautions. Try asking: 'What medicines should I take today?'";
        session.lastSpokenText = fallback;
        return { reply: fallback, detectedLang, codeSwitched, intent: "clarify", stepLabel: "Helpful Prompt", actions: [] };
      }
    }
  }

  return { STATES, createSession, buildGreeting, processTurn };
})();
