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

const els = {
  toggle: document.getElementById('toggle'),
  status: document.getElementById('status'),
  statusLabel: document.querySelector('#status .label'),
  error: document.getElementById('error'),
  transcript: document.getElementById('transcript'),
};

let pc = null;          // RTCPeerConnection
let micStream = null;   // MediaStream du micro
let dc = null;          // DataChannel pour les events texte
let remoteAudioEl = null;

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

async function fetchEphemeralKey() {
  const r = await fetch('/session');
  if (!r.ok) {
    throw new Error(`Impossible d'obtenir un token (HTTP ${r.status})`);
  }
  const data = await r.json();
  if (!data.client_secret || !data.client_secret.value) {
    throw new Error('Réponse /session invalide : pas de client_secret');
  }
  return data.client_secret.value;
}

async function startConversation() {
  clearError();
  setState(STATES.CONNECTING);

  try {
    const ephemeralKey = await fetchEphemeralKey();

    pc = new RTCPeerConnection();

    remoteAudioEl = document.createElement('audio');
    remoteAudioEl.autoplay = true;
    pc.ontrack = (event) => {
      remoteAudioEl.srcObject = event.streams[0];
    };

    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of micStream.getTracks()) {
      pc.addTrack(track, micStream);
    }

    dc = pc.createDataChannel('oai-events');
    dc.addEventListener('message', onDataChannelMessage);
    dc.addEventListener('open', () => setState(STATES.LISTENING));

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    const sdpResponse = await fetch(
      'https://api.openai.com/v1/realtime?model=gpt-realtime',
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

    const answer = { type: 'answer', sdp: await sdpResponse.text() };
    await pc.setRemoteDescription(answer);

    // L'état passera à LISTENING quand le datachannel s'ouvrira.
  } catch (err) {
    stopConversation();
    throw err;
  }
}

function stopConversation() {
  if (dc) {
    try { dc.close(); } catch {}
    dc = null;
  }
  if (pc) {
    try { pc.close(); } catch {}
    pc = null;
  }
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

function onDataChannelMessage(event) {
  let msg;
  try { msg = JSON.parse(event.data); } catch { return; }

  // Indicateur "speaking" : OpenAI Realtime émet response.audio.* pendant la parole de l'IA
  if (msg.type === 'response.audio.delta' || msg.type === 'output_audio_buffer.started') {
    setState(STATES.SPEAKING);
  }
  if (msg.type === 'response.audio.done' || msg.type === 'output_audio_buffer.stopped') {
    setState(STATES.LISTENING);
  }

  // Transcription (côté IA et côté utilisateur)
  if (msg.type === 'response.audio_transcript.delta' && msg.delta) {
    appendTranscript('AI: ' + msg.delta);
  }
  if (msg.type === 'conversation.item.input_audio_transcription.completed' && msg.transcript) {
    appendTranscript('YOU: ' + msg.transcript);
  }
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

// Export pour debug
window.__oral = { setState, showError, clearError, appendTranscript, STATES };
