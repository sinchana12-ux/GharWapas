// Automated JS test suite for GharWapas NLU, Teach-Back, Safety, and 9-Step Dialogue Flow.
const window = globalThis;

function assert(cond, msg) {
  if (!cond) {
    throw new Error("ASSERTION FAILED: " + msg);
  }
}

load("/Users/durugappapatrer/.gemini/antigravity/scratch/gharwapas/static/js/i18n.js");
load("/Users/durugappapatrer/.gemini/antigravity/scratch/gharwapas/static/js/nlu-engine.js");
load("/Users/durugappapatrer/.gemini/antigravity/scratch/gharwapas/static/js/teachback-engine.js");
load("/Users/durugappapatrer/.gemini/antigravity/scratch/gharwapas/static/js/dialogue-manager.js");

const samplePatient = {
  id: "pat-test",
  preferredLanguage: "en",
  carePlan: {
    verified: true,
    lastVerifiedAt: "2026-11-30 08:00 PM IST",
    medications: [
      {
        id: "med-ecosprin",
        name: "Ecosprin AV",
        dosage: "75mg",
        quantity: "1 tablet",
        slots: ["morning"],
        times: ["08:30 AM"],
        foodRelation: "After breakfast",
        instructions: "1 tablet after breakfast",
        simpleExplanation: "Eat breakfast first, then swallow 1 tablet.",
        needsVerification: false,
        teachBackStatus: "pending",
        statusBySlot: { morning: "due" },
      },
      {
        id: "med-metformin",
        name: "Metformin",
        dosage: "500mg",
        quantity: "1 tablet",
        slots: ["morning", "night"],
        times: ["08:30 AM", "08:30 PM"],
        foodRelation: "After food",
        instructions: "1 tablet after breakfast and dinner",
        simpleExplanation: "Take 1 tablet after breakfast and after dinner.",
        needsVerification: false,
        teachBackStatus: "pending",
        statusBySlot: { morning: "missed", night: "upcoming" },
      },
    ],
    appointments: [{ title: "Cardio Review", date: "05 Dec 2026", time: "10:30 AM", doctor: "Dr. Rao", location: "OPD", notes: "Bring strips" }],
    diet: { eat: ["Idli"], avoid: ["Salt", "Fried food"] },
    precautions: ["Do not lift heavy weights"],
  },
};

// 1. Test 9-step voice flow + teach-back rejection of bare "Yes" + contradiction + success + check-in
const sess = window.GharWapasDialogue.createSession("en");
const g = window.GharWapasDialogue.buildGreeting(sess, samplePatient);
assert(g.reply.includes("Namaste! Welcome to GharWapas"), "Greeting must match Step 1");

const t2 = window.GharWapasDialogue.processTurn(sess, "What medicines should I take today?", samplePatient);
assert(t2.intent === "todays_medicines", "Should detect todays_medicines");
assert(t2.reply.includes("Ecosprin AV") && t2.reply.includes("Would you like me to repeat that?"), "Step 3-4 failed");

const t4 = window.GharWapasDialogue.processTurn(sess, "No", samplePatient);
assert(t4.intent === "start_teachback", "Should start teach-back");

const t5Bare = window.GharWapasDialogue.processTurn(sess, "Yes", samplePatient);
assert(t5Bare.intent === "teachback_bare_yes", "Must reject bare Yes in teach-back");

const t5Wrong = window.GharWapasDialogue.processTurn(sess, "Before breakfast", samplePatient);
assert(t5Wrong.intent === "teachback_retry", "Must catch contradiction (before vs after breakfast)");

// Next failure escalates to caregiver
const t5Escalate = window.GharWapasDialogue.processTurn(sess, "ok", samplePatient);
assert(t5Escalate.intent === "teachback_escalate", "Second failure should escalate to caregiver");
assert(t5Escalate.actions.some((a) => a.type === "create_alert"), "Should emit caregiver alert");

// Verify fresh teach-back pass leads to Step 7 and Step 9
const sessPass = window.GharWapasDialogue.createSession("en");
window.GharWapasDialogue.processTurn(sessPass, "What medicines should I take today?", samplePatient);
window.GharWapasDialogue.processTurn(sessPass, "No", samplePatient);
const tPass = window.GharWapasDialogue.processTurn(sessPass, "I will take it in the morning after breakfast", samplePatient);
assert(tPass.intent === "teachback_passed", "Accurate teach-back should pass");
assert(tPass.reply.includes("unusual discomfort"), "Should transition to Step 7 recovery question");
const tCheckin = window.GharWapasDialogue.processTurn(sessPass, "No discomfort, I feel fine", samplePatient);
assert(tCheckin.intent === "checkin_saved", "Should save daily check-in at Step 9");

// 2. Test code-switching (Kannada+English & Hindi+English)
const knMix = window.GharWapasNLU.detectLanguageAndMix("ಇವತ್ತು morning tab ಯಾವುದು ತಗೋಬೇಕು?", "kn");
assert(knMix.detectedLang === "kn" && knMix.codeSwitched === true, "Should detect KN+EN code-switching");
const hiMix = window.GharWapasNLU.detectLanguageAndMix("Aaj subah ka medicine kaunsa hai?", "hi");
assert(hiMix.detectedLang === "hi" && hiMix.codeSwitched === true, "Should detect HI+EN code-switching");

// 3. Test fuzzy misheard medicine confirmation (never silently guess!)
const sessFuzzy = window.GharWapasDialogue.createSession("en");
const tFuzzy = window.GharWapasDialogue.processTurn(sessFuzzy, "Tell me about Metformine", samplePatient);
assert(tFuzzy.intent === "confirm_medicine", "Borderline medicine typo must ask confirmation");

// 4. Test safety refusal
const tSafety = window.GharWapasDialogue.processTurn(sessFuzzy, "Can I take two tablets instead?", samplePatient);
assert(tSafety.intent === "safety_refusal", "Must refuse dosage change");

// 5. Test multilingual red-flag stop
const sessUrgent = window.GharWapasDialogue.createSession("kn");
const tUrgent = window.GharWapasDialogue.processTurn(sessUrgent, "ನನಗೆ ತುಂಬಾ ಎದೆ ನೋವು ಇದೆ", samplePatient);
assert(tUrgent.urgentEmergency === true && sessUrgent.state === "urgent_halted", "Kannada chest pain must halt flow");

print("ALL JS VOICE, TEACH-BACK, CODE-SWITCH & SAFETY TESTS PASSED!");
