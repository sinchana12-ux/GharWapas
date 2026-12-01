/**
 * Teach-Back Understanding Check Engine for GharWapas.
 * Signature safety feature: verifies comprehension in the patient's own words
 * rather than accepting a bare "yes".
 */
window.GharWapasTeachBack = (() => {
  const AFTER_FOOD_PATTERNS = [
    /\bafter\b/i, /\bpost\b/i, /\bwith\s*food\b/i, /\beating\s*first\b/i,
    /ಊಟದ\s*ನಂತರ/, /ತಿಂಡಿ\s*ನಂತರ/, /ತಿಂದ\s*ಮೇಲೆ/, /ನಂತರ/, /aadmele/i, /mele/i,
    /खाने\s*के\s*बाद/, /नाश्ते\s*के\s*बाद/, /बाद\s*में/, /ke\s*baad/i, /baad\s*me/i,
  ];

  const BEFORE_FOOD_PATTERNS = [
    /\bbefore\b/i, /\bempty\s*stomach\b/i, /\bprior\s*to\b/i,
    /ಊಟಕ್ಕೆ\s*ಮೊದಲು/, /ತಿಂಡಿಗೆ\s*ಮೊದಲು/, /ಖಾಲಿ\s*ಹೊಟ್ಟೆ/, /ಮೊದಲು/, /modlu/i, /modalu/i, /khali\s*hotte/i,
    /खाने\s*से\s*पहले/, /खाली\s*पेट/, /पहले/, /pehle/i, /khali\s*pet/i,
  ];

  const SLOT_PATTERNS = {
    morning: [/\bmorning\b/i, /\bbreakfast\b/i, /ಬೆಳಗ್ಗೆ/, /ತಿಂಡಿ/, /belagge/i, /सुबह/, /नाश्ते/, /subah/i, /nashta/i],
    afternoon: [/\bafternoon\b/i, /\blunch\b/i, /\bnoon\b/i, /ಮಧ್ಯಾಹ್ನ/, /madhyana/i, /दोपहर/, /dopahar/i],
    evening: [/\bevening\b/i, /ಸಂಜೆ/, /sanje/i, /शाम/, /shaam/i],
    night: [/\bnight\b/i, /\bdinner\b/i, /\bbedtime\b/i, /\bsleep\b/i, /ರಾತ್ರಿ/, /ratri/i, /रात/, /raat/i],
  };

  function evaluate(userText, med, attemptsSoFar = 0) {
    const NLU = window.GharWapasNLU;

    // Rule 1: Never mark understood simply because the patient says "yes"
    if (NLU.isBareAffirmation(userText)) {
      return {
        outcome: attemptsSoFar >= 2 ? "escalate_caregiver" : "bare_affirmation",
        understood: false,
        reason: "Patient only said yes/ok without repeating the timing or food instruction.",
      };
    }

    const expectedFood = (med.foodRelation || "").toLowerCase();
    const expectsAfter = expectedFood.includes("after") || expectedFood.includes("with");
    const expectsBefore = expectedFood.includes("before") || expectedFood.includes("empty");

    const saidAfter = AFTER_FOOD_PATTERNS.some((rx) => rx.test(userText));
    const saidBefore = BEFORE_FOOD_PATTERNS.some((rx) => rx.test(userText));

    const expectedSlots = med.slots || [];
    const mentionedSlots = Object.keys(SLOT_PATTERNS).filter((slot) =>
      SLOT_PATTERNS[slot].some((rx) => rx.test(userText))
    );

    // Check dangerous food-timing contradiction
    if ((expectsAfter && saidBefore) || (expectsBefore && saidAfter)) {
      return {
        outcome: attemptsSoFar >= 1 ? "escalate_caregiver" : "misunderstood",
        understood: false,
        reason: expectsAfter
          ? "Patient thought it should be taken BEFORE food, but it must be taken AFTER food."
          : "Patient thought it should be taken AFTER food, but it must be taken BEFORE food.",
      };
    }

    // Check slot mismatch (e.g., medicine is night only, patient says morning)
    if (expectedSlots.length > 0 && mentionedSlots.length > 0) {
      const slotOverlap = mentionedSlots.some((s) => expectedSlots.includes(s));
      if (!slotOverlap) {
        return {
          outcome: attemptsSoFar >= 1 ? "escalate_caregiver" : "misunderstood",
          understood: false,
          reason: `Patient mentioned ${mentionedSlots.join(", ")}, expected ${expectedSlots.join(", ")}.`,
        };
      }
    }

    const foodCorrect = (expectsAfter && saidAfter) || (expectsBefore && saidBefore) || (!expectsAfter && !expectsBefore);
    const slotCorrect = expectedSlots.length === 0 || mentionedSlots.some((s) => expectedSlots.includes(s));

    if (foodCorrect && slotCorrect && (saidAfter || saidBefore || mentionedSlots.length > 0)) {
      return {
        outcome: "understood",
        understood: true,
        reason: "Patient accurately restated timing and food instruction in their own words.",
      };
    }

    // Partial match (e.g., got slot right, forgot after/before food, or vice versa)
    if (attemptsSoFar >= 1) {
      return {
        outcome: "escalate_caregiver",
        understood: false,
        reason: "Incomplete recall after simplified explanation; escalating to caregiver support.",
      };
    }

    return {
      outcome: "misunderstood",
      understood: false,
      reason: "Patient missed key timing (morning/night) or food rule (before/after meal).",
    };
  }

  return { evaluate };
})();
