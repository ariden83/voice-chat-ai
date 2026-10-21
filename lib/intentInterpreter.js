// Modèle rapide/économique pour l'interprétation d'intention.
const MODEL = 'claude-haiku-4-5-20251001';
const API_URL = 'https://api.anthropic.com/v1/messages';

// Construit le prompt one-shot envoyé à Claude. Pur (testable).
export function buildPrompt(text, projectNames) {
  return [
    'Tu es un routeur d\'intention pour un assistant vocal de codage.',
    'La transcription vocale est imparfaite : le jargon technique est souvent déformé',
    '(par exemple « repo » → « ripo », « repository » → « riz positori », « go » peut être collé à un autre mot).',
    '',
    `Projets disponibles : ${projectNames.join(', ')}.`,
    '',
    `Transcription de l'utilisateur : "${text}"`,
    '',
    'Réponds UNIQUEMENT par un objet JSON sur une seule ligne, sans aucun texte autour, parmi :',
    '- {"intent":"open_project","project":"<nom EXACT pris dans la liste>"} s\'il veut ouvrir / aller dans un projet (mappe le nom déformé au plus proche de la liste).',
    '- {"intent":"list_projects"} s\'il demande quels projets / repos sont disponibles.',
    '- {"intent":"end_session"} s\'il veut terminer / fermer la session.',
    '- {"intent":"rescan"} s\'il veut rafraîchir / recharger la liste des projets.',
    '- {"intent":"forward"} pour toute autre chose (vraie demande de code, ou intention indéterminée).',
  ].join('\n');
}

// Extrait l'intent du texte renvoyé par le modèle. Pur (testable).
// Toujours tolérant : retourne {intent:'forward'} en cas de doute.
export function parseIntent(modelText) {
  const m = (modelText || '').match(/\{[^{}]*\}/);
  if (!m) return { intent: 'forward' };
  let obj;
  try {
    obj = JSON.parse(m[0]);
  } catch {
    return { intent: 'forward' };
  }
  if (obj.intent === 'open_project') {
    return { intent: 'open_project', arg: String(obj.project || '').trim() };
  }
  if (obj.intent === 'list_projects' || obj.intent === 'end_session' || obj.intent === 'rescan') {
    return { intent: obj.intent };
  }
  return { intent: 'forward' };
}

// Crée une fonction interpret(text, projectNames) -> Promise<{intent, arg?}>
// qui interroge Claude Haiku via l'API Messages (rapide). Nécessite une clé
// ANTHROPIC_API_KEY côté serveur. `fetchFn` injectable pour les tests.
export function createIntentInterpreter({
  fetchFn = fetch,
  apiKey = process.env.ANTHROPIC_API_KEY,
  model = MODEL,
} = {}) {
  return async function interpret(text, projectNames) {
    if (!apiKey) throw new Error('ANTHROPIC_API_KEY manquante');
    const res = await fetchFn(API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 100,
        messages: [{ role: 'user', content: buildPrompt(text, projectNames) }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
    const data = await res.json();
    const out = (data.content || [])
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('');
    return parseIntent(out);
  };
}
