import { classifyIntent } from './intentRouter.js';
import { classify as classifyTool } from './permissionGate.js';
import { summarizeTool, summarizeText, summarizeResult, permissionSummary } from './voiceSummarizer.js';

export function createConnectionHandler({ session, registry, manifestPath, projectsRoots, send, interpret }) {
  let manifest = registry.readManifest(manifestPath);
  if (!manifest) {
    manifest = registry.scan(projectsRoots);
    registry.writeManifest(manifestPath, manifest);
  }
  let pendingPermission = null;

  // Résout toute demande de permission en attente en REFUS. Évite qu'une session
  // arrêtée (end_session, changement de repo, déconnexion) laisse Claude Code
  // figé sur un canUseTool jamais résolu.
  function cancelPendingPermission() {
    if (pendingPermission) {
      const resolve = pendingPermission;
      pendingPermission = null;
      resolve(false);
    }
  }

  function rescan() {
    manifest = registry.scan(projectsRoots);
    registry.writeManifest(manifestPath, manifest);
    send({ type: 'say', text: `Liste mise à jour, ${manifest.projects.length} projets trouvés.` });
  }

  async function startSession(targetCwd) {
    await session.start({
      cwd: targetCwd,
      canUseTool: async (toolName, input) => {
        const klass = classifyTool(toolName, input, { cwd: targetCwd });
        if (klass === 'auto') {
          send({ type: 'say', text: summarizeTool(toolName, input) });
          return { behavior: 'allow' };
        }
        send({ type: 'permission_request', summary: permissionSummary(toolName, input) });
        const allow = await new Promise((res) => { pendingPermission = res; });
        pendingPermission = null;
        return allow ? { behavior: 'allow' } : { behavior: 'deny', message: "Refusé par l'utilisateur." };
      },
      onMessage: (msg) => {
        if (msg.type === 'assistant') {
          for (const block of msg.message.content) {
            if (block.type === 'text' && block.text.trim()) {
              // Le client logue déjà tout `say` en « AI: » dans le transcript.
              send({ type: 'say', text: summarizeText(block.text) });
            }
          }
        } else if (msg.type === 'result') {
          // Le SDK émet un `result` à la fin de CHAQUE tour (pas en fin de
          // session). On ne dit donc pas un « C'est fait » canné à chaque tour
          // (ce serait faux après une simple question de clarification) : le
          // texte de Claude a déjà été lu. On annonce seulement les erreurs,
          // et on repasse en écoute pour le tour suivant.
          if (msg.subtype && msg.subtype !== 'success') {
            send({ type: 'say', text: summarizeResult(msg) });
          }
          send({ type: 'state', value: 'idle' });
        }
      },
      onError: (err) => {
        send({ type: 'say', text: `La session Claude a rencontré une erreur : ${err.message}. Je l'ai fermée.` });
        send({ type: 'state', value: 'idle' });
      },
    });
  }

  async function onUtterance(text) {
    let { intent, arg } = classifyIntent(text);

    // Fallback LLM : si la regex ne reconnaît pas de commande et qu'AUCUNE session
    // n'est ouverte, c'est presque sûrement une commande mal transcrite (STT). On
    // demande à Claude Haiku d'interpréter le texte déformé contre la liste des
    // projets. (Avec une session ouverte, un `forward` = vraie requête de code →
    // transmise telle quelle à Claude, pas d'appel LLM.)
    if (intent === 'forward' && interpret && !session.isRunning()) {
      try {
        const refined = await interpret(text, manifest.projects.map((p) => p.name));
        if (refined && refined.intent) {
          intent = refined.intent;
          arg = refined.arg;
        }
      } catch {
        /* l'interprète a échoué : on conserve le `forward` d'origine */
      }
    }

    if (intent === 'rescan') return rescan();
    if (intent === 'list_projects') {
      const names = manifest.projects.map((p) => p.name);
      if (!names.length) {
        send({ type: 'say', text: 'Je n\'ai aucun projet en liste. Dis « rafraîchis la liste des projets ».' });
      } else {
        send({ type: 'say', text: `Tu as ${names.length} projet${names.length > 1 ? 's' : ''} : ${names.join(', ')}.` });
      }
      return;
    }
    if (intent === 'end_session') {
      cancelPendingPermission();
      if (session.isRunning()) await session.stop();
      send({ type: 'say', text: "Session Claude Code fermée. Je reste à l'écoute." });
      send({ type: 'state', value: 'idle' });
      return;
    }
    if (intent === 'open_project') {
      const m = registry.match(arg, manifest.projects);
      if (!m) {
        send({ type: 'say', text: `Je ne trouve pas de projet proche de ${arg}. Dis "rafraîchis la liste" si tu viens de l'ajouter.` });
        return;
      }
      if (session.isRunning()) {
        cancelPendingPermission();
        await session.stop();
      }
      await startSession(m.path);
      send({ type: 'say', text: `J'ouvre ${m.name} dans ${m.root}. Que veux-tu faire ?` });
      return;
    }
    // forward
    if (!session.isRunning()) {
      send({ type: 'say', text: 'Aucun projet ouvert. Dis-moi d\'abord dans quel repo aller.' });
      return;
    }
    send({ type: 'state', value: 'working' });
    session.send(text);
  }

  function onPermissionReply(allow) {
    if (pendingPermission) {
      const resolve = pendingPermission;
      pendingPermission = null;
      resolve(allow);
    }
  }

  // Appelé quand la connexion WebSocket se ferme : libère une éventuelle
  // permission en attente et arrête la session Claude Code proprement.
  async function onClose() {
    cancelPendingPermission();
    if (session.isRunning()) await session.stop();
  }

  async function onMessage(raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'utterance') return onUtterance(msg.text);
    if (msg.type === 'permission_reply') return onPermissionReply(msg.allow);
  }

  return { onMessage, onUtterance, onPermissionReply, onClose };
}
