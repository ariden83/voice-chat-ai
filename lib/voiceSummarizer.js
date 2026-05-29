import path from 'node:path';

function base(p) {
  return p ? path.basename(p) : '';
}

export function summarizeTool(toolName, input = {}) {
  switch (toolName) {
    case 'Read':       return `Je lis ${base(input.file_path)}.`;
    case 'Edit':
    case 'MultiEdit':  return `Je modifie ${base(input.file_path)}.`;
    case 'Write':      return `J'écris ${base(input.file_path)}.`;
    case 'Grep':       return `Je recherche dans le code.`;
    case 'Glob':       return `Je cherche des fichiers.`;
    case 'Bash':       return `J'exécute une commande.`;
    default:           return `J'utilise l'outil ${toolName}.`;
  }
}

export function permissionSummary(toolName, input = {}) {
  if (toolName === 'Bash') {
    return `Claude veut exécuter la commande : ${input.command}. J'autorise ?`;
  }
  const p = input.file_path || input.path;
  return `Claude veut ${summarizeTool(toolName, input).toLowerCase().replace(/\.$/, '')}${p ? ` (${p})` : ''}, hors du projet. J'autorise ?`;
}

export function summarizeText(text = '') {
  return text
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/[#*`_>~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function summarizeResult(msg) {
  if (msg.subtype === 'success') {
    const tail = summarizeText(msg.result || '');
    return tail ? `C'est fait. ${tail}` : `C'est fait.`;
  }
  return `La session a rencontré une erreur.`;
}
