/** Services — tool kinds + label proxies. */
import { t, phaseLabel, phaseShort as phaseShortI18n, kindLabel } from '../../i18n.js';

export const toolMeta = (name) => {
  const value = String(name || '').toLowerCase();
  if (value.includes('mcp') || value.includes('jarvislab') || value.includes('context7') || value.includes('deepwiki') || value.includes('use_tool')) {
    return { type: 'MCP', iconKey: 'mcp', className: 'mcp' };
  }
  if (value.includes('browser') || value.includes('computer') || value.includes('playwright')) {
    return { type: 'Browser', iconKey: 'browser', className: 'browser' };
  }
  if (value.includes('terminal') || value.includes('shell') || value.includes('process') || value.includes('execute') || value.includes('bash') || value.includes('run_terminal')) {
    return { type: 'Terminal', iconKey: 'terminal', className: 'terminal' };
  }
  if (value.includes('file') || value.includes('patch') || value.includes('write') || value.includes('read') || value.includes('edit') || value.includes('grep') || value.includes('search_replace')) {
    return { type: 'File', iconKey: 'file', className: 'file' };
  }
  if (value.includes('web') || value.includes('search') || value.includes('http') || value.includes('fetch') || value.includes('curl') || value.includes('open_page')) {
    return { type: 'Web', iconKey: 'web', className: 'web' };
  }
  if (value.includes('vision') || value.includes('video') || value.includes('speech') || value.includes('image') || value.includes('imagine')) {
    return { type: 'Media AI', iconKey: 'ai', className: 'ai' };
  }
  if (value.includes('skill')) {
    return { type: 'Skill', iconKey: 'skill', className: 'other' };
  }
  return { type: 'Tool', iconKey: 'tool', className: 'other' };
};

export const phaseLabels = new Proxy({}, {
  get: (_t, prop) => (typeof prop === 'string' ? phaseLabel(prop) : undefined),
});
export const phaseShort = new Proxy({}, {
  get: (_t, prop) => (typeof prop === 'string' ? phaseShortI18n(prop) : undefined),
});
export const kindLabels = new Proxy({}, {
  get: (_t, prop) => (typeof prop === 'string' ? kindLabel(prop) : undefined),
});

export const liveLabel = (item) => {
  if (item.alive) return t('live_direct');
  if (item.processAlive) return t('live_process');
  return t('live_idle');
};
