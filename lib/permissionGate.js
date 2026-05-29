import path from 'node:path';

const SHELL_TOOLS = new Set(['Bash', 'BashOutput', 'KillShell', 'KillBash']);
const PATH_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

function isInside(target, cwd) {
  const resolved = path.resolve(cwd, target);
  const rel = path.relative(cwd, resolved);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function classify(toolName, input, { cwd }) {
  if (SHELL_TOOLS.has(toolName)) return 'risky';
  if (PATH_TOOLS.has(toolName)) {
    const p = input.file_path || input.path || input.notebook_path;
    if (p && !isInside(p, cwd)) return 'risky';
  }
  return 'auto';
}
