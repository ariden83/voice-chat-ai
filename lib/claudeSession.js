import { query } from '@anthropic-ai/claude-agent-sdk';
import { createAsyncQueue } from './asyncQueue.js';

export function createClaudeSession({ queryFn = query } = {}) {
  let input = null;
  let abort = null;
  let running = false;

  async function start({ cwd, canUseTool, onMessage, onError }) {
    if (running) throw new Error('session already running');
    input = createAsyncQueue();
    abort = new AbortController();
    running = true;

    const q = queryFn({
      prompt: input.iterable,
      options: { cwd, canUseTool, permissionMode: 'default', abortController: abort },
    });

    (async () => {
      try {
        for await (const message of q) onMessage(message);
      } catch (err) {
        if (!abort.signal.aborted) onError(err);
      } finally {
        running = false;
      }
    })();
  }

  function send(text) {
    if (!running) throw new Error('no active session');
    input.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null });
  }

  async function stop() {
    if (!running) return;
    abort.abort();
    input.end();
    running = false;
  }

  return { start, send, stop, isRunning: () => running };
}
