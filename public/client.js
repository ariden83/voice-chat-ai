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

// Stubs — remplacés en Task 7
async function startConversation() {
  clearError();
  setState(STATES.CONNECTING);
  // Simulation pour vérifier la machine d'état
  await new Promise(r => setTimeout(r, 500));
  setState(STATES.LISTENING);
  appendTranscript('[stub] connection établie');
}

function stopConversation() {
  setState(STATES.IDLE);
  appendTranscript('[stub] déconnecté');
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

// Export pour Task 7
window.__oral = { setState, showError, clearError, appendTranscript, STATES };
