function normalize(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // retire les accents
    .trim();
}

const END_SESSION = /\b(termine|ferme|fermer|arrete|arreter|quitte|stoppe|stop)\b.*\b(session|claude|code)\b/;
const RESCAN = /\b(rafraichi|rafraichis|recharge|reactualise|rescanne?|scanne?|met[s]? a jour)\b.*\b(liste|projet|projets)\b/;
// Demande de la liste des projets. La reconnaissance vocale FR déforme souvent
// « repos » (entendu « ripaux », « ripo », « dépôt »…), donc on ne se fie pas
// au seul mot-projet. Signal robuste : tournure interrogative (« quels… »)
// COMBINÉE au mot « disponible » — peu importe le nom déformé au milieu.
// On garde aussi les correspondances exactes mot-projet pour les phrases sans
// « disponible ». Une requête de codage (« ajoute la liste des projets… »)
// n'a ni « quel » ni « disponible » et reste donc un forward.
const QUEL = '(quel|quels|quelle|quelles)';
const PROJECT_WORD = '(repo|repos|ripo|ripos|ripaux|projet|projets|depot|depots|dossier|dossiers)';
const LIST_PROJECTS = new RegExp(
  `\\b${QUEL}\\b.*\\bdisponible` +
  `|\\bdisponible.*\\b${QUEL}\\b` +
  `|\\b${QUEL}\\b.*\\b${PROJECT_WORD}\\b` +
  `|\\b${PROJECT_WORD}\\b.*\\bdisponible`
);
const OPEN = /\b(va|aller|aller dans|ouvre|ouvrir|passe|place|deplace|deplace toi|place toi)\b.*\b(repo|projet|dossier|depot)\b\s+(.+)$/;

export function classifyIntent(rawText) {
  const text = normalize(rawText);
  if (END_SESSION.test(text)) return { intent: 'end_session' };
  if (RESCAN.test(text)) return { intent: 'rescan' };
  if (LIST_PROJECTS.test(text)) return { intent: 'list_projects' };
  const open = text.match(OPEN);
  if (open) return { intent: 'open_project', arg: open[3].trim() };
  return { intent: 'forward' };
}
