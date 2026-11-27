import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { SidecarApp } from 'sidecar_sdk';

const BOOKKEEPING_TYPES = new Set(['CONVERSATION_HISTORY', 'CHECKPOINT']);

function getBrainRoots() {
  const roots = [];
  const seen = new Set();
  const home = homedir();
  const candidates = [
    ['App', join(home, '.gemini', 'antigravity', 'brain')],
    ['IDE', join(home, '.gemini', 'antigravity-ide', 'brain')],
    ['CLI', join(home, '.gemini', 'antigravity-cli', 'brain')],
  ];
  if (process.env.ANTIGRAVITY_BRAIN_DIR) {
    candidates.unshift(['Custom', process.env.ANTIGRAVITY_BRAIN_DIR]);
  }
  for (const [label, dir] of candidates) {
    try {
      if (existsSync(dir) && statSync(dir).isDirectory()) {
        const abs = resolve(dir);
        if (!seen.has(abs)) {
          seen.add(abs);
          roots.push({ label, dir: abs });
        }
      }
    } catch {
      // ignore inaccessible directories
    }
  }
  return roots;
}

function findTranscriptFiles(convDir) {
  const logsDir = join(convDir, '.system_generated', 'logs');
  if (!existsSync(logsDir)) return [];

  for (const fname of ['transcript_full.jsonl', 'transcript.jsonl']) {
    const fpath = join(logsDir, fname);
    try {
      if (existsSync(fpath) && statSync(fpath).isFile() && statSync(fpath).size > 0) {
        return [fpath];
      }
    } catch {
      // ignore
    }
  }

  for (const sub of ['chunks/transcript_full', 'chunks/transcript']) {
    const cdir = join(logsDir, ...sub.split('/'));
    try {
      if (existsSync(cdir) && statSync(cdir).isDirectory()) {
        const files = readdirSync(cdir)
          .filter((f) => f.endsWith('.jsonl'))
          .sort()
          .map((f) => join(cdir, f));
        if (files.length > 0) return files;
      }
    } catch {
      // ignore
    }
  }
  return [];
}

function cleanUserPrompt(raw) {
  if (!raw) return '';
  const m = raw.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
  let text = m ? m[1] : raw;
  text = text.replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '');
  text = text.replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/gi, '');
  return text.trim();
}

function readJsonlRecords(files, maxLines = 300) {
  const rawLines = [];
  for (const fpath of files) {
    try {
      const content = readFileSync(fpath, 'utf8');
      rawLines.push(...content.split(/\r?\n/));
    } catch {
      continue;
    }
  }
  const sliced = maxLines && rawLines.length > maxLines ? rawLines.slice(-maxLines) : rawLines;
  const records = [];
  for (const line of sliced) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (obj && typeof obj === 'object') records.push(obj);
    } catch {
      // skip incomplete trailing line while writing
    }
  }
  records.sort((a, b) => (Number(a.step_index) || 0) - (Number(b.step_index) || 0));
  return records;
}

function summarizeToolCall(tc) {
  if (!tc || typeof tc !== 'object') {
    return { name: String(tc || 'tool'), summary: '', raw_args: '' };
  }
  const name = tc.name || tc.tool_name || (tc.function && tc.function.name) || 'unknown_tool';
  let args = tc.args ?? tc.arguments ?? (tc.function && tc.function.arguments) ?? {};
  if (typeof args === 'string') {
    try {
      args = JSON.parse(args);
    } catch {
      return { name, summary: args.slice(0, 140), raw_args: args.slice(0, 1000) };
    }
  }
  if (!args || typeof args !== 'object') {
    return { name, summary: String(args).slice(0, 140), raw_args: String(args).slice(0, 1000) };
  }

  const priorityKeys = [
    'AbsolutePath', 'TargetFile', 'CommandLine', 'Url', 'url', 'Query', 'query',
    'Prompt', 'Instruction', 'Description', 'Action', 'SearchPath', 'DirectoryPath',
    'Role', 'Message', 'Recipient',
  ];
  const parts = [];
  for (const k of priorityKeys) {
    if (args[k] !== undefined && args[k] !== null && args[k] !== '') {
      let val = String(args[k]).replace(/\s+/g, ' ').trim();
      if (val.length > 100) val = val.slice(0, 97) + '...';
      parts.push(`${k}: ${val}`);
      if (parts.length >= 2) break;
    }
  }
  if (parts.length === 0) {
    for (const [k, v] of Object.entries(args).slice(0, 2)) {
      let val = String(v).replace(/\s+/g, ' ').trim();
      if (val.length > 90) val = val.slice(0, 87) + '...';
      parts.push(`${k}: ${val}`);
    }
  }
  let rawStr = '';
  try {
    rawStr = JSON.stringify(args, null, 2);
  } catch {
    rawStr = String(args);
  }
  if (rawStr.length > 1500) rawStr = rawStr.slice(0, 1500) + '\n... (已截断)';
  return { name, summary: parts.join(' | '), raw_args: rawStr };
}

export function listSessions(limit = 40) {
  const roots = getBrainRoots();
  const sessions = [];
  const now = Date.now();

  for (const { label, dir } of roots) {
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const convDir = join(dir, ent.name);
      const files = findTranscriptFiles(convDir);
      if (files.length === 0) continue;

      let mtimeMs = 0;
      try {
        mtimeMs = Math.max(...files.map((f) => statSync(f).mtimeMs));
      } catch {
        continue;
      }

      let title = '';
      let latestStatus = 'DONE';
      let stepCount = 0;
      let hasBrowserOrSub = false;

      try {
        const firstChunk = readFileSync(files[0], 'utf8').split(/\r?\n/).slice(0, 25);
        for (const ln of firstChunk) {
          if (!ln.trim()) continue;
          try {
            const obj = JSON.parse(ln);
            if (obj.type === 'USER_INPUT' || obj.source === 'USER_EXPLICIT') {
              const cleaned = cleanUserPrompt(String(obj.content || ''));
              if (cleaned) {
                title = cleaned.split(/\r?\n/)[0].slice(0, 56);
                break;
              }
            }
          } catch {
            // ignore
          }
        }
        const tail = readJsonlRecords([files[files.length - 1]], 25);
        if (tail.length > 0) {
          const last = tail[tail.length - 1];
          stepCount = (Number(last.step_index) || tail.length - 1) + 1;
          latestStatus = String(last.status || 'DONE');
          for (const r of tail.slice(-10)) {
            const tcs = Array.isArray(r.tool_calls) ? r.tool_calls : [];
            for (const tc of tcs) {
              const nm = String((tc && tc.name) || tc || '').toLowerCase();
              if (nm.includes('browser') || nm.includes('subagent')) {
                hasBrowserOrSub = true;
              }
            }
          }
        }
      } catch {
        // ignore
      }

      if (!title) title = `会话 ${ent.name.slice(0, 8)}`;
      const updatedAgo = Math.max(0, Math.floor((now - mtimeMs) / 1000));
      const isActive = updatedAgo < 30 || latestStatus.toUpperCase() === 'RUNNING';

      sessions.push({
        id: `${label}::${ent.name}`,
        conv_id: ent.name,
        flavor: label,
        title,
        mtimeMs,
        updated_ago: updatedAgo,
        is_active: isActive,
        latest_status: latestStatus,
        step_count: stepCount,
        has_browser_or_sub: hasBrowserOrSub,
      });
    }
  }

  sessions.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return {
    sessions: sessions.slice(0, limit),
    roots: roots.map((r) => `${r.label}: ${r.dir}`),
  };
}

export function loadSessionDetail(sessionKey, maxSteps = 300) {
  if (!sessionKey || !sessionKey.includes('::')) return { error: 'invalid session id', steps: [] };
  const [flavor, convId] = sessionKey.split('::');
  if (!convId || convId.includes('/') || convId.includes('\\') || convId.includes('..')) {
    return { error: 'invalid conv id', steps: [] };
  }

  const rootObj = getBrainRoots().find((r) => r.label === flavor);
  if (!rootObj) return { error: 'root not found', steps: [] };
  const convDir = join(rootObj.dir, convId);
  if (!existsSync(convDir)) return { error: 'session not found', steps: [] };

  const files = findTranscriptFiles(convDir);
  if (files.length === 0) return { id: sessionKey, conv_id: convId, flavor, steps: [], stats: {} };

  const records = readJsonlRecords(files, maxSteps);
  const steps = [];
  let prevFp = null;
  let repeatStreak = 0;
  let totalThinking = 0;
  let totalTools = 0;

  for (const r of records) {
    const rtype = String(r.type || 'UNKNOWN');
    const source = String(r.source || '');
    const status = String(r.status || 'DONE');
    const stepIdx = Number(r.step_index) || 0;
    const createdAt = String(r.created_at || '');
    const thinking = String(r.thinking || '').trim();
    let content =
      typeof r.content === 'string'
        ? r.content
        : r.content !== undefined && r.content !== null
          ? JSON.stringify(r.content, null, 2)
          : '';

    if (rtype === 'USER_INPUT' || source === 'USER_EXPLICIT') {
      content = cleanUserPrompt(content);
    }

    const rawTcs = Array.isArray(r.tool_calls) ? r.tool_calls : [];
    const toolCalls = rawTcs.map(summarizeToolCall);

    if (thinking) totalThinking += 1;
    totalTools += toolCalls.length;

    let fp = null;
    if (toolCalls.length > 0) {
      fp = toolCalls.map((tc) => `${tc.name}:${tc.summary.slice(0, 50)}`).join('|');
    }
    if (fp && fp === prevFp) {
      repeatStreak += 1;
    } else if (fp) {
      prevFp = fp;
      repeatStreak = 1;
    }

    if (content.length > 4000) {
      content = content.slice(0, 4000) + '\n... (内容较长已折叠显示)';
    }

    steps.push({
      step_index: stepIdx,
      type: rtype,
      source,
      status,
      created_at: createdAt,
      thinking,
      content: content.trim(),
      tool_calls: toolCalls,
      input_tokens: r.input_tokens ?? null,
      output_tokens: r.output_tokens ?? null,
      is_bookkeeping: BOOKKEEPING_TYPES.has(rtype),
      repeat_hint: repeatStreak >= 3,
      repeat_streak: repeatStreak >= 3 ? repeatStreak : 0,
    });
  }

  const lastFile = files[files.length - 1];
  return {
    id: sessionKey,
    conv_id: convId,
    flavor,
    file_used: lastFile.split(/[/\\]/).pop(),
    steps,
    stats: {
      shown_steps: steps.length,
      thinking_count: totalThinking,
      tool_call_count: totalTools,
    },
  };
}

// 仅在由 Antigravity Sidecar 运行时启动 SidecarApp
if (process.env.THOUGHT_MONITOR_TEST_MODE !== '1') {
  const app = new SidecarApp();

  app.page('/', () => readFileSync(new URL('./index.html', import.meta.url), 'utf8'));

  app.api('/api/sessions', () => listSessions(40));

  app.api('/api/session', (data) => {
    const id = data && typeof data.id === 'string' ? data.id : '';
    return loadSessionDetail(id, 300);
  });

  app.run();
}
