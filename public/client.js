const STATES = {
  IDLE: 'idle',
  CONNECTING: 'connecting',
  LISTENING: 'listening',
  SPEAKING: 'speaking',
};

const LABELS = {
  idle: 'Idle',
  connecting: 'Connecting...',
  listening: 'Listening',
  speaking: 'Speaking',
};

const PROVIDER_KEY = 'oralProvider';
const PROVIDERS = {
  openai: {
    storageKey: 'oralOpenaiKey',
    label: 'OpenAI key:',
    placeholder: 'sk-...',
    hint: 'Stockée en <code>localStorage</code>. Envoyée au serveur local uniquement pour relayer l\'appel à OpenAI (CORS).',
  },
  anthropic: {
    storageKey: 'oralAnthropicKey',
    label: 'Anthropic key:',
    placeholder: 'sk-ant-...',
    hint: 'Stockée en <code>localStorage</code>. Appel direct au navigateur (header <code>anthropic-dangerous-direct-browser-access</code>). Pas de serveur impliqué.',
  },
};

const MODEL_OPENAI = 'gpt-realtime';
const VOICE = 'alloy';
const MODEL_ANTHROPIC = 'claude-haiku-4-5-20251001';
const INSTRUCTIONS =
  'Tu es un assistant vocal francophone. Réponds de manière concise et naturelle, ' +
  'comme dans une vraie conversation orale. Évite les listes à puces et les structures trop formelles. ' +
  'N\'utilise jamais d\'émojis ni de caractères décoratifs : ta réponse est lue à voix haute, ' +
  'aucune description de symbole ne doit être entendue. ' +
  'N\'utilise aucune abréviation : écris « par exemple » plutôt que « ex. », « et caetera » plutôt que « etc. », ' +
  '« Monsieur » plutôt que « M. », « numéro » plutôt que « n° ». Écris les acronymes en toutes lettres quand ils ne se ' +
  'prononcent pas naturellement. Évite les URL, chemins de fichiers, et toute notation qui sonne mal lue à voix haute.';

const els = {
  toggle: document.getElementById('toggle'),
  status: document.getElementById('status'),
  statusLabel: document.querySelector('#status .label'),
  error: document.getElementById('error'),
  transcript: document.getElementById('transcript'),
  keyPanelToggle: document.getElementById('keyPanelToggle'),
  keyPanel: document.getElementById('keyPanel'),
  keyInput: document.getElementById('keyInput'),
  keySave: document.getElementById('keySave'),
  keyClear: document.getElementById('keyClear'),
  keyStatus: document.getElementById('keyStatus'),
  keyLabel: document.getElementById('keyLabel'),
  keyHint: document.getElementById('keyHint'),
  providerRadios: document.querySelectorAll('input[name="provider"]'),
};

let currentState = STATES.IDLE;

function setState(state) {
  currentState = state;
  els.status.dataset.state = state;
  els.statusLabel.textContent = LABELS[state];
  const active = state !== STATES.IDLE;
  els.toggle.dataset.active = String(active);
  els.toggle.textContent = active ? 'Stop conversation' : 'Start conversation';
}

function showError(message) {
  els.error.textContent = message;
  els.error.hidden = false;
}

function clearError() {
  els.error.hidden = true;
  els.error.textContent = '';
}

function appendTranscript(line) {
  els.transcript.textContent += line + '\n';
}

/* ---------- Provider selection ---------- */

function getProvider() {
  try {
    const p = localStorage.getItem(PROVIDER_KEY);
    return PROVIDERS[p] ? p : 'openai';
  } catch { return 'openai'; }
}

function setProvider(name) {
  if (!PROVIDERS[name]) return;
  try { localStorage.setItem(PROVIDER_KEY, name); } catch {}
  for (const r of els.providerRadios) r.checked = (r.value === name);
  const cfg = PROVIDERS[name];
  els.keyLabel.textContent = cfg.label;
  els.keyInput.placeholder = cfg.placeholder;
  els.keyHint.innerHTML = cfg.hint;
  renderKeyStatus();
}

for (const r of els.providerRadios) {
  r.addEventListener('change', () => {
    if (r.checked) setProvider(r.value);
  });
}

/* ---------- Key storage (per provider) ---------- */

function getStoredKey() {
  try { return localStorage.getItem(PROVIDERS[getProvider()].storageKey) || ''; }
  catch { return ''; }
}

function renderKeyStatus() {
  const k = getStoredKey();
  if (!k) {
    els.keyStatus.textContent = 'not set';
    els.keyStatus.className = 'mono miss';
  } else {
    els.keyStatus.textContent = k.slice(0, 7) + '… (' + k.length + ' chars)';
    els.keyStatus.className = 'mono ok';
  }
}

function openKeyPanel() {
  els.keyPanel.hidden = false;
  els.keyPanelToggle.setAttribute('aria-expanded', 'true');
  els.keyPanelToggle.textContent = 'Clé API ▾';
}

function closeKeyPanel() {
  els.keyPanel.hidden = true;
  els.keyPanelToggle.setAttribute('aria-expanded', 'false');
  els.keyPanelToggle.textContent = 'Clé API ▴';
}

els.keyPanelToggle.addEventListener('click', () => {
  if (els.keyPanel.hidden) openKeyPanel();
  else closeKeyPanel();
});

els.keySave.addEventListener('click', () => {
  const val = els.keyInput.value.trim();
  if (!val) {
    els.keyStatus.textContent = 'empty';
    els.keyStatus.className = 'mono miss';
    return;
  }
  try {
    localStorage.setItem(PROVIDERS[getProvider()].storageKey, val);
    els.keyInput.value = '';
    renderKeyStatus();
    clearError();
  } catch (e) {
    showError('Impossible d\'enregistrer la clé : ' + e.message);
  }
});

els.keyClear.addEventListener('click', () => {
  try {
    localStorage.removeItem(PROVIDERS[getProvider()].storageKey);
    renderKeyStatus();
  } catch (e) {
    showError('Impossible d\'effacer la clé : ' + e.message);
  }
});

/* ==========================================================================
 * Provider: OpenAI Realtime (WebRTC)
 * ==========================================================================
 */

let pc = null;
let micStream = null;
let dc = null;
let remoteAudioEl = null;

async function mintEphemeralToken(apiKey) {
  const r = await fetch('/session', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-OpenAI-Key': apiKey,
    },
    body: JSON.stringify({
      session: {
        type: 'realtime',
        model: MODEL_OPENAI,
        instructions: INSTRUCTIONS,
        audio: { output: { voice: VOICE } },
      },
    }),
  });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(`Mint token failed (HTTP ${r.status}): ${text || r.statusText}`);
  }
  const data = await r.json();
  const token = data.value || (data.client_secret && data.client_secret.value);
  if (!token) {
    throw new Error('Réponse OpenAI invalide : pas de token éphémère dans ' + JSON.stringify(data).slice(0, 200));
  }
  return token;
}

async function startOpenAI(apiKey) {
  setState(STATES.CONNECTING);
  try {
    const ephemeralKey = await mintEphemeralToken(apiKey);

    pc = new RTCPeerConnection();

    remoteAudioEl = document.createElement('audio');
    remoteAudioEl.autoplay = true;
    pc.ontrack = (event) => { remoteAudioEl.srcObject = event.streams[0]; };

    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of micStream.getTracks()) {
      pc.addTrack(track, micStream);
    }

    dc = pc.createDataChannel('oai-events');
    dc.addEventListener('message', onOpenAIDataChannelMessage);
    dc.addEventListener('open', () => setState(STATES.LISTENING));

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    const sdpResponse = await fetch(
      `https://api.openai.com/v1/realtime/calls?model=${encodeURIComponent(MODEL_OPENAI)}`,
      {
        method: 'POST',
        body: offer.sdp,
        headers: {
          'Authorization': `Bearer ${ephemeralKey}`,
          'Content-Type': 'application/sdp',
        },
      }
    );

    if (!sdpResponse.ok) {
      const text = await sdpResponse.text();
      throw new Error(`OpenAI Realtime a refusé l'offre (${sdpResponse.status}): ${text}`);
    }

    await pc.setRemoteDescription({ type: 'answer', sdp: await sdpResponse.text() });
  } catch (err) {
    stopOpenAI();
    throw err;
  }
}

function stopOpenAI() {
  if (dc) { try { dc.close(); } catch {} dc = null; }
  if (pc) { try { pc.close(); } catch {} pc = null; }
  if (micStream) {
    for (const t of micStream.getTracks()) t.stop();
    micStream = null;
  }
  if (remoteAudioEl) {
    remoteAudioEl.srcObject = null;
    remoteAudioEl = null;
  }
  setState(STATES.IDLE);
}

function onOpenAIDataChannelMessage(event) {
  let msg;
  try { msg = JSON.parse(event.data); } catch { return; }

  if (msg.type === 'response.audio.delta' || msg.type === 'output_audio_buffer.started') {
    setState(STATES.SPEAKING);
  }
  if (msg.type === 'response.audio.done' || msg.type === 'output_audio_buffer.stopped') {
    setState(STATES.LISTENING);
  }
  if (msg.type === 'response.audio_transcript.delta' && msg.delta) {
    appendTranscript('AI: ' + msg.delta);
  }
  if (msg.type === 'conversation.item.input_audio_transcription.completed' && msg.transcript) {
    appendTranscript('YOU: ' + msg.transcript);
  }
}

/* ==========================================================================
 * Provider: Anthropic (Web Speech + Claude + speechSynthesis)
 * ==========================================================================
 */

let recognition = null;
let aiSpeaking = false;
let anthropicHistory = [];

function pickFrenchVoice() {
  const voices = window.speechSynthesis.getVoices();
  return voices.find(v => v.lang && v.lang.toLowerCase().startsWith('fr')) || null;
}

function stripEmojis(s) {
  // Couvre les pictogrammes étendus (émojis, dingbats) + variation selectors +
  // ZWJ utilisés dans les séquences d'emojis composés.
  return s
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[‍️]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function speakText(text) {
  return new Promise((resolve) => {
    const clean = stripEmojis(text);
    if (!clean) return resolve();
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = 'fr-FR';
    const fr = pickFrenchVoice();
    if (fr) u.voice = fr;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
  });
}

async function callClaude(apiKey, history) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: MODEL_ANTHROPIC,
      max_tokens: 512,
      system: INSTRUCTIONS,
      messages: history,
    }),
  });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(`Claude HTTP ${r.status}: ${text || r.statusText}`);
  }
  const data = await r.json();
  const reply = (data.content || []).find(b => b.type === 'text');
  if (!reply || !reply.text) {
    throw new Error('Pas de réponse texte de Claude');
  }
  return reply.text;
}

async function startAnthropic(apiKey) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    throw new Error('Web Speech API non disponible. Utilise Chrome / Edge.');
  }
  if (!window.speechSynthesis) {
    throw new Error('speechSynthesis non disponible.');
  }

  // Prime micro permission early (sinon SpeechRecognition se lance sans demander explicitement)
  setState(STATES.CONNECTING);
  micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  // On garde le MediaStream actif (sinon Chrome retire l'autorisation pour SpeechRecognition)

  anthropicHistory = [];

  recognition = new SR();
  recognition.lang = 'fr-FR';
  recognition.continuous = true;
  recognition.interimResults = false;

  recognition.onresult = async (event) => {
    if (aiSpeaking) return;
    const last = event.results[event.results.length - 1];
    if (!last.isFinal) return;
    const text = (last[0].transcript || '').trim();
    if (!text) return;

    aiSpeaking = true;
    // Abort la reco immédiatement : flush son buffer interne pour qu'elle
    // ne ré-émette pas un onresult contenant la voix TTS captée par le micro.
    try { recognition.abort(); } catch {}

    appendTranscript('YOU: ' + text);
    anthropicHistory.push({ role: 'user', content: text });
    setState(STATES.SPEAKING);

    try {
      const reply = await callClaude(apiKey, anthropicHistory);
      anthropicHistory.push({ role: 'assistant', content: reply });
      appendTranscript('AI: ' + reply);
      await speakText(reply);
    } catch (err) {
      showError(err.message);
    } finally {
      aiSpeaking = false;
      if (currentState !== STATES.IDLE) {
        setState(STATES.LISTENING);
        // Repart sur une session de reco fraîche, sans rien de bufferisé.
        try { recognition.start(); } catch {}
      }
    }
  };

  recognition.onerror = (event) => {
    if (event.error === 'no-speech' || event.error === 'aborted') return;
    showError('SpeechRecognition: ' + event.error);
  };

  recognition.onend = () => {
    // Restart seulement si on n'est pas en train de gérer une réponse IA
    // (sinon le finally du onresult s'en charge proprement).
    if (currentState !== STATES.IDLE && !aiSpeaking) {
      try { recognition.start(); } catch {}
    }
  };

  recognition.start();
  setState(STATES.LISTENING);
}

function stopAnthropic() {
  if (recognition) {
    try { recognition.onend = null; recognition.stop(); } catch {}
    recognition = null;
  }
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  if (micStream) {
    for (const t of micStream.getTracks()) t.stop();
    micStream = null;
  }
  aiSpeaking = false;
  setState(STATES.IDLE);
}

/* ==========================================================================
 * Dispatcher
 * ==========================================================================
 */

async function startConversation() {
  clearError();
  const apiKey = getStoredKey();
  if (!apiKey) {
    openKeyPanel();
    els.keyInput.focus();
    throw new Error('Aucune clé configurée pour ce provider. Renseigne-la dans le panneau.');
  }
  const provider = getProvider();
  if (provider === 'openai') return startOpenAI(apiKey);
  if (provider === 'anthropic') return startAnthropic(apiKey);
  throw new Error('Provider inconnu : ' + provider);
}

function stopConversation() {
  const provider = getProvider();
  if (provider === 'anthropic') stopAnthropic();
  else stopOpenAI();
}

els.toggle.addEventListener('click', () => {
  if (currentState === STATES.IDLE) {
    startConversation().catch(err => {
      showError(err.message);
      setState(STATES.IDLE);
    });
  } else {
    stopConversation();
  }
});

window.addEventListener('beforeunload', stopConversation);

setProvider(getProvider());
if (!getStoredKey()) openKeyPanel();

window.__oral = { setState, showError, clearError, appendTranscript, STATES, getProvider };
