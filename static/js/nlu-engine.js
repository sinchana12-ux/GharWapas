/**
 * Multilingual NLU, Code-Switching, Phonetic Medicine Matcher, and Safety Guardrail Engine.
 * Supports Kannada, Hindi, English, and mixed-language (Kanglish / Hinglish) utterances.
 */
window.GharWapasNLU = (() => {
  const KANNADA_SCRIPT = /[\u0C80-\u0CFF]/;
  const DEVANAGARI_SCRIPT = /[\u0900-\u097F]/;

  const ROMAN_KN_HINTS = [
    "belagge", "madhyana", "ratri", "sanje", "oota", "tindi", "maatre", "matre",
    "haudu", "howdu", "illa", "bega", "aadmele", "modlu", "modalu", "novvu", "novu",
    "thindi", "thagobeku", "tagobeku", "yavaga", "yavdu", "ivattu", "maretu",
    "aaspattre", "sari", "bedaa", "beda", "kelasa", "magalu", "maga",
  ];

  const ROMAN_HI_HINTS = [
    "subah", "dopahar", "shaam", "raat", "khana", "nashta", "dawai", "dava", "goli",
    "haan", "hanji", "nahi", "baad", "pehle", "dard", "kab", "kaunsi", "kaunsa",
    "aaj", "chhoot", "bhool", "bhul", "aspatal", "theek", "thik", "bechaini", "batao",
    "lena", "liya", "khali", "pet", "mat", "kya", "kaise",
  ];

  // Red-flag emergency keywords across EN / HI / KN / Romanized
  const RED_FLAG_PATTERNS = [
    // English
    /chest\s*pain/i, /chest\s*tight/i, /can'?t\s*breathe/i, /shortness\s*of\s*breath/i,
    /breathless/i, /difficulty\s*breathing/i, /heavy\s*bleed/i, /bleeding/i,
    /faint/i, /unconscious/i, /severe\s*dizz/i, /high\s*fever/i, /pus\b/i,
    /wound\s*(?:red|swollen|bleed|open)/i, /blurred\s*vision/i, /seizure/i, /stroke/i,
    /severe\s*pain/i, /unbearable\s*pain/i, /sweating\s*(?:a\s*lot|heavy)/i,
    // Hindi & Hinglish
    /सीने\s*में\s*दर्द/, /सांस\s*(?:फूल|लेने\s*में\s*तकल|नहीं)/, /चक्कर/, /बेहोश/, /तेज\s*बुखार/,
    /ज्यादा\s*खून/, /खून\s*बह/, /घाव\s*से\s*मवाद/, /बहुत\s*दर्द/,
    /seene\s*me(?:in)?\s*dard/i, /saans\s*(?:phool|nahi|takleef)/i, /chakkar/i,
    /behosh/i, /tez\s*bukhar/i, /khoon\s*(?:bah|aa)/i, /jyada\s*dard/i, /bahut\s*dard/i,
    // Kannada & Kanglish
    /ಎದೆ\s*ನೋವು/, /ಉಸಿರಾಟದ\s*ತೊಂದರೆ/, /ಉಸಿರು\s*ಕಟ್ಟ/, /ತಲೆ\s*ಸುತ್ತು/, /ರಕ್ತಸ್ರಾವ/, /ರಕ್ತ\s*ಬರು/,
    /ತೀವ್ರ\s*ಜ್ವರ/, /ಮೂರ್ಛೆ/, /ಗಾಯ.*ಕೀವು/, /ತುಂಬಾ\s*ನೋವು/,
    /ede\s*nov/i, /usirata/i, /usiru\s*katt/i, /tale\s*suttu/i, /rakta/i,
    /jasti\s*jvara/i, /tumba\s*nov/i, /kevu/i,
  ];

  const SAFETY_BLOCK_PATTERNS = [
    /take\s*(?:two|2|three|3|double|extra|more)\s*(?:tablet|pill|dose)/i,
    /increase\s*(?:the\s*)?dose/i, /double\s*(?:the\s*)?dose/i,
    /stop\s*(?:taking|my)\s*(?:medicine|tablet)/i, /skip\s*(?:medicine|tablet)/i,
    /change\s*(?:my\s*)?(?:dosage|dose|medicine)/i,
    /what\s*disease/i, /diagnose/i, /prescribe/i, /which\s*new\s*medicine/i,
    /दो\s*गोली\s*ले\s*लूं/, /दवाई\s*बंद\s*कर/, /खुराक\s*बढ़ा/,
    /ಎರಡು\s*ಮಾತ್ರೆ\s*ತಗೋಬಹುದಾ/, /ಮಾತ್ರೆ\s*ನಿಲ್ಲಿಸ/,
    /do\s*goli\s*le\s*lu/i, /dose\s*badha/i, /eradu\s*maatre/i,
  ];

  const BARE_AFFIRMATIONS = new Set([
    "yes", "yeah", "yep", "ok", "okay", "sure", "right", "understood", "got it", "fine",
    "haan", "han", "hanji", "ji", "theek", "theek hai", "thik hai", "samjha", "samajh gaya", "samajh gayi",
    "हाँ", "हां", "जी", "ठीक है", "समझ गया", "समझ गई", "अच्छा",
    "haudu", "howdu", "sari", "ok sari", "gotthu", "arthaytu",
    "ಹೌದು", "ಸರಿ", "ಅರ್ಥವಾಯಿತು", "ಗೊತ್ತಾಯಿತು",
  ]);

  const NEGATIONS = new Set([
    "no", "nope", "no thanks", "not needed", "don't", "dont", "none", "nothing",
    "nahi", "na", "nahin", "mat", "kuch nahi",
    "नहीं", "ना", "कुछ नहीं", "जरूरत नहीं",
    "illa", "beda", "bedaa", "enu illa", "yaavudu illa",
    "ಇಲ್ಲ", "ಬೇಡ", "ಏನೂ ಇಲ್ಲ",
  ]);

  function normalize(text) {
    return (text || "")
      .toLowerCase()
      .replace(/[.,!?।|"'()]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function detectLanguageAndMix(text, fallbackLang = "en") {
    const hasKnScript = KANNADA_SCRIPT.test(text);
    const hasHiScript = DEVANAGARI_SCRIPT.test(text);
    const norm = normalize(text);
    const tokens = norm.split(" ");

    const hasRomanKn = tokens.some((t) => ROMAN_KN_HINTS.includes(t));
    const hasRomanHi = tokens.some((t) => ROMAN_HI_HINTS.includes(t));
    const hasEnglishMedical = /\b(medicine|tablet|tab|morning|breakfast|lunch|dinner|night|sugar|bp|appointment|doctor|pain|fever|food|after|before|missed|today|repeat|caregiver|mg)\b/i.test(text);

    let detected = fallbackLang;
    if (hasKnScript || hasRomanKn) detected = "kn";
    else if (hasHiScript || hasRomanHi) detected = "hi";
    else if (hasEnglishMedical && !hasKnScript && !hasHiScript) {
      // Keep user's preferred language if pure English words in fallbackLang, or switch if explicit English sentence
      detected = tokens.length >= 3 ? "en" : fallbackLang;
    }

    const codeSwitched =
      ((hasKnScript || hasRomanKn) && hasEnglishMedical) ||
      ((hasHiScript || hasRomanHi) && hasEnglishMedical);

    return { detectedLang: detected, codeSwitched };
  }

  function levenshtein(a, b) {
    const m = a.length;
    const n = b.length;
    if (!m) return n;
    if (!n) return m;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      }
    }
    return dp[m][n];
  }

  function similarity(a, b) {
    const x = a.toLowerCase();
    const y = b.toLowerCase();
    const maxLen = Math.max(x.length, y.length);
    if (maxLen === 0) return 1;
    return 1 - levenshtein(x, y) / maxLen;
  }

  /**
   * Matches spoken tokens against verified medicine names in patient's care plan.
   * Never silently guesses borderline matches (0.58 - 0.81); flags for confirmation.
   */
  function matchMedicine(text, medications = []) {
    const norm = normalize(text);
    const words = norm.split(" ").filter((w) => w.length >= 4);
    let best = null;
    let bestScore = 0;

    for (const med of medications) {
      const medBase = med.name.toLowerCase().split(/[\s(]/)[0];
      const exactRx = new RegExp(`\\b${medBase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
      if (exactRx.test(norm)) {
        return { match: med, confidence: 1.0, needsConfirmation: false };
      }
      for (const word of words) {
        const score = similarity(word, medBase);
        if (score > bestScore) {
          bestScore = score;
          best = med;
        }
      }
    }

    if (best && bestScore >= 0.58) {
      return { match: best, confidence: bestScore, needsConfirmation: true };
    }
    return { match: null, confidence: 0, needsConfirmation: false };
  }

  function detectRedFlags(text) {
    const matched = [];
    for (const rx of RED_FLAG_PATTERNS) {
      const m = text.match(rx);
      if (m) matched.push(m[0]);
    }
    return matched;
  }

  function isSafetyBlocked(text) {
    return SAFETY_BLOCK_PATTERNS.some((rx) => rx.test(text));
  }

  function isBareAffirmation(text) {
    const norm = normalize(text);
    return BARE_AFFIRMATIONS.has(norm);
  }

  function isNegation(text) {
    const norm = normalize(text);
    return NEGATIONS.has(norm);
  }

  function classifyIntent(text, medications = []) {
    const norm = normalize(text);
    const redFlags = detectRedFlags(text);
    if (redFlags.length > 0) {
      return { intent: "emergency_red_flag", redFlags };
    }

    if (isSafetyBlocked(text)) {
      return { intent: "safety_refusal" };
    }

    // Missed medicines check
    if (
      /\b(missed|miss|forgot|forget|skipped|skip|pending|left)\b/i.test(norm) ||
      /(?:ಮರೆತ|ಬಿಟ್ಟ|ಬಾಕಿ|maretu|baki)/.test(norm) ||
      /(?:छूट|भूल|बाकी|chhoot|bhool|bhul|baki)/.test(norm)
    ) {
      return { intent: "missed_medicines" };
    }

    // Today's medicines
    if (
      /\b(medicine|medicines|tablet|tablets|pill|pills|dose|meds|take today|what.*take)\b/i.test(norm) ||
      /(?:ಮಾತ್ರೆ|ಔಷಧ|maatre|matre|aushadha)/.test(norm) ||
      /(?:दवाई|दवा|गोली|dawai|dava|goli)/.test(norm)
    ) {
      // Check if they specifically say "I took ..."
      if (/\b(i took|already took|taken|finished|completed)\b/i.test(norm) || /(?:ತಗೊಂಡೆ|ತೆಗೆದುಕೊಂಡೆ|thagonde|le li|liya|kha li)/.test(norm) || /(?:ले ली|लिया|खा ली)/.test(norm)) {
        return { intent: "mark_taken", medMatch: matchMedicine(text, medications) };
      }
      return { intent: "todays_medicines", medMatch: matchMedicine(text, medications) };
    }

    // Check specific medicine name mention (even with accent typo)
    const medCheck = matchMedicine(text, medications);
    if (medCheck.match) {
      return { intent: "todays_medicines", medMatch: medCheck };
    }

    // Next hospital appointment
    if (
      /\b(appointment|visit|doctor|hospital|checkup|check-up|opd|review|clinic)\b/i.test(norm) ||
      /(?:ಆಸ್ಪತ್ರೆ|ಭೇಟಿ|ಡಾಕ್ಟರ್|aaspattre|bheti)/.test(norm) ||
      /(?:अस्पताल|डॉक्टर|विज़िट|जाँच|aspatal|kab jana)/.test(norm)
    ) {
      return { intent: "next_appointment" };
    }

    // Food / diet avoid
    if (
      /\b(food|eat|diet|avoid|drink|breakfast|lunch|dinner|fruit|salt|sugar|oil)\b/i.test(norm) ||
      /(?:ಆಹಾರ|ತಿನ್ನ|ಊಟ|ತಿಂಡಿ|oota|thindi|tinnabeku|tinnabaradu)/.test(norm) ||
      /(?:खाना|भोजन|खान|परहेज|khana|parhez)/.test(norm)
    ) {
      return { intent: "food_avoid" };
    }

    // Surgery / recovery precautions
    if (
      /\b(precaution|precautions|care|surgery|wound|lift|walk|exercise|stairs|bath|dressing|avoid doing)\b/i.test(norm) ||
      /(?:ಜಾಗ್ರತೆ|ಎಚ್ಚರಿಕೆ|ಶಸ್ತ್ರಚಿಕಿತ್ಸೆ|ಗಾಯ|jagrute)/.test(norm) ||
      /(?:सावधानी|सर्जरी|घाव|टांके|savdhani|dhyan)/.test(norm)
    ) {
      return { intent: "precautions" };
    }

    // Call caregiver
    if (
      /\b(caregiver|family|daughter|son|help|call|assist|nurse)\b/i.test(norm) ||
      /(?:ಸಹಾಯ|ಕುಟುಂಬ|ಮಗಳು|ಮಗ|ಫೋನ್)/.test(norm) ||
      /(?:मदद|परिवार|बेटा|बेटी|कॉल|madad|bulao)/.test(norm)
    ) {
      return { intent: "call_caregiver" };
    }

    // Repeat request
    if (/\b(repeat|again|pardon|what|didn'?t hear|slower)\b/i.test(norm) || /(?:ಮತ್ತೊಮ್ಮೆ|ಮತ್ತೆ ಹೇಳಿ|ಇನ್ನೊಮ್ಮೆ)/.test(norm) || /(?:फिर से|दोबारा|phir se|dobara)/.test(norm)) {
      return { intent: "repeat_request" };
    }

    // Feeling good / bad during greeting or check-in
    if (
      /\b(good|fine|better|okay|ok|well|great|no pain|comfortable|no discomfort)\b/i.test(norm) ||
      /(?:ಚೆನ್ನಾಗಿ|ಪರವಾಗಿಲ್ಲ|ನೋವು ಇಲ್ಲ|chennagi|aarama)/.test(norm) ||
      /(?:अच्छा|ठीक हूँ|बढ़िया|कोई दर्द नहीं|theek hoon|accha|badhiya)/.test(norm)
    ) {
      if (isBareAffirmation(norm)) return { intent: "affirmation_only" };
      return { intent: "feeling_good" };
    }

    if (
      /\b(mild pain|little pain|tired|weak|sore|discomfort|uncomfortable|not feeling good|ache)\b/i.test(norm) ||
      /(?:ನೋವು|ಸುಸ್ತು|ಅಸ್ವಸ್ಥತೆ|novu|sustu)/.test(norm) ||
      /(?:दर्द|कमजोरी|तकलीफ|थकान|dard|kamzori|takleef)/.test(norm)
    ) {
      return { intent: "feeling_discomfort" };
    }

    if (isBareAffirmation(norm)) return { intent: "affirmation_only" };
    if (isNegation(norm)) return { intent: "negation" };

    return { intent: "unknown" };
  }

  return {
    normalize,
    detectLanguageAndMix,
    matchMedicine,
    detectRedFlags,
    isSafetyBlocked,
    isBareAffirmation,
    isNegation,
    classifyIntent,
  };
})();
