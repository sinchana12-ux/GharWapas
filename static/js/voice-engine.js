/**
 * GharWapas Voice Engine:
 * - Web Speech API ASR (kn-IN, hi-IN, en-IN)
 * - Web Speech Synthesis TTS with elderly-friendly slower pacing
 * - Silence timeout (7s), background-noise / low-confidence detection,
 *   and seamless fallback to large text / tap controls.
 */
window.GharWapasVoice = (() => {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let recognition = null;
  let silenceTimer = null;
  let audioCtx = null;
  let micStream = null;
  let noiseInterval = null;
  let isListening = false;
  let speechRate = 0.88; // Elderly-friendly default pace

  function isSupported() {
    return Boolean(SpeechRecognition);
  }

  function setSpeechRate(rate) {
    speechRate = rate;
  }

  function stopSpeaking() {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  function speak(text, langCode = "en", onStart, onEnd) {
    if (!("speechSynthesis" in window)) {
      if (onEnd) onEnd();
      return;
    }
    stopSpeaking();
    const L = window.GharWapasI18n.getLang(langCode);
    const cleanText = (text || "").replace(/⚠️/g, "").replace(/\n+/g, ". ");
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.rate = speechRate;
    utter.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices() || [];
    let chosen = null;
    for (const loc of L.ttsFallbacks) {
      chosen = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(loc.toLowerCase()));
      if (chosen) break;
    }
    if (chosen) {
      utter.voice = chosen;
      utter.lang = chosen.lang;
    } else {
      utter.lang = L.speechLocale;
    }

    utter.onstart = () => {
      if (onStart) onStart();
    };
    utter.onend = () => {
      if (onEnd) onEnd();
    };
    utter.onerror = () => {
      if (onEnd) onEnd();
    };

    try {
      window.speechSynthesis.speak(utter);
    } catch (_) {
      if (onEnd) onEnd();
    }
  }

  function _cleanupMicMonitor() {
    if (noiseInterval) {
      clearInterval(noiseInterval);
      noiseInterval = null;
    }
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
    if (audioCtx) {
      try {
        audioCtx.close();
      } catch (_) {}
      audioCtx = null;
    }
  }

  function stopListening() {
    isListening = false;
    if (silenceTimer) {
      clearTimeout(silenceTimer);
      silenceTimer = null;
    }
    if (recognition) {
      try {
        recognition.stop();
      } catch (_) {}
    }
    _cleanupMicMonitor();
  }

  async function startListening({ langCode = "kn", onTranscript, onNoise, onSilence, onError, onLevel, onEnd }) {
    stopSpeaking();
    stopListening();

    if (!SpeechRecognition) {
      if (onError) {
        onError("speech_unsupported", "Browser speech recognition is unavailable here. Use the large tap buttons, text box, or Voice Simulator below.");
      }
      return false;
    }

    isListening = true;
    let gotSpeechResult = false;
    let highNoiseCount = 0;

    // Optional ambient noise monitoring via Web Audio API
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AudioContext();
        const src = audioCtx.createMediaStreamSource(micStream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        noiseInterval = setInterval(() => {
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((a, b) => a + b, 0) / data.length;
          if (onLevel) onLevel(Math.min(100, Math.round(avg * 1.6)));
          if (avg > 95) highNoiseCount += 1;
        }, 250);
      } catch (_) {
        // Ignore if mic visualizer blocked; SpeechRecognition still handles mic
      }
    }

    const L = window.GharWapasI18n.getLang(langCode);
    recognition = new SpeechRecognition();
    recognition.lang = L.speechLocale;
    recognition.interimResults = false;
    recognition.maxAlternatives = 3;
    recognition.continuous = false;

    silenceTimer = setTimeout(() => {
      if (!gotSpeechResult && isListening) {
        stopListening();
        if (onSilence) onSilence();
      }
    }, 7500);

    recognition.onresult = (event) => {
      gotSpeechResult = true;
      if (silenceTimer) clearTimeout(silenceTimer);
      const res = event.results && event.results[0] && event.results[0][0];
      const transcript = res ? res.transcript.trim() : "";
      const confidence = res && typeof res.confidence === "number" ? res.confidence : 0.85;

      stopListening();

      if (!transcript) {
        if (onSilence) onSilence();
        return;
      }
      // Detect noisy audio or low confidence
      if ((confidence > 0 && confidence < 0.52) || highNoiseCount >= 10) {
        if (onNoise) onNoise(transcript, confidence);
        return;
      }
      if (onTranscript) onTranscript(transcript, confidence);
    };

    recognition.onerror = (event) => {
      const err = event.error || "unknown";
      stopListening();
      if (err === "no-speech") {
        if (onSilence) onSilence();
      } else if (err === "audio-capture" || err === "not-allowed") {
        if (onError) onError(err, "Microphone permission is blocked or unavailable. You can type or tap the quick voice buttons below.");
      } else {
        if (onError) onError(err, "Could not capture clear speech. Please try again or use the large tap buttons.");
      }
    };

    recognition.onend = () => {
      if (isListening && !gotSpeechResult) {
        // Ended early without result
        isListening = false;
        _cleanupMicMonitor();
      }
      if (onEnd) onEnd();
    };

    try {
      recognition.start();
      return true;
    } catch (e) {
      stopListening();
      if (onError) onError("start_failed", "Could not start microphone. Please use tap buttons or Voice Simulator.");
      return false;
    }
  }

  return {
    isSupported,
    setSpeechRate,
    speak,
    stopSpeaking,
    startListening,
    stopListening,
  };
})();
