/** BSW — pure formatters (no DOM). */
import { t, localeTag } from '../../i18n.js';

export const stableJson = (value) => {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
};

export const ago = (date) => {
  if (!date) return t('time_unknown');
  const ms = Date.now() - new Date(date).getTime();
  if (Number.isNaN(ms)) return t('time_unknown');
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return t('time_sec_ago', { n: seconds });
  if (seconds < 3600) return t('time_min_ago', { n: Math.floor(seconds / 60) });
  return t('time_hr_ago', { n: Math.floor(seconds / 3600) });
};

export const clockTime = (date) => {
  if (!date) return '—';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString(localeTag(), { hour: '2-digit', minute: '2-digit', second: '2-digit' });
};

export const fmtMs = (ms) => {
  if (ms == null || Number.isNaN(Number(ms))) return '—';
  const n = Number(ms);
  if (n < 1000) return `${Math.round(n)} ms`;
  if (n < 60_000) return `${(n / 1000).toFixed(1)} s`;
  return `${(n / 60_000).toFixed(1)} m`;
};

export const hashAngle = (id) => {
  let h = 0;
  const s = String(id);
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return (h % 360) * (Math.PI / 180);
};
