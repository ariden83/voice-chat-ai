function normalize(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // retire les accents
    .trim();
}

const END_SESSION = /\b(termine|ferme|fermer|arrete|arreter|quitte|stoppe|stop)\b.*\b(session|claude|code)\b/;
const RESCAN = /\b(rafraichi|rafraichis|recharge|reactualise|rescanne?|scanne?|met[s]? a jour)\b.*\b(liste|projet|projets)\b/;
const OPEN = /\b(va|aller|aller dans|ouvre|ouvrir|passe|place|deplace|deplace toi|place toi)\b.*\b(repo|projet|dossier|depot)\b\s+(.+)$/;

export function classifyIntent(rawText) {
  const text = normalize(rawText);
  if (END_SESSION.test(text)) return { intent: 'end_session' };
  if (RESCAN.test(text)) return { intent: 'rescan' };
  const open = text.match(OPEN);
  if (open) return { intent: 'open_project', arg: open[3].trim() };
  return { intent: 'forward' };
}
