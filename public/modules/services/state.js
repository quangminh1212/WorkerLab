/** Services — runtime state bag (RTE shared memory). */
import { ACTIVE_PHASES, POLL_OPTIONS, FILTER_OPTIONS } from '../bsw/constants.js';
import { loadChoice, loadNumber } from '../bsw/storage.js';

export { ACTIVE_PHASES, POLL_OPTIONS, FILTER_OPTIONS };

export const els = {
  board: document.querySelector('#board'),
  flow: document.querySelector('#flow'),
  stats: document.querySelector('#stats'),
  health: document.querySelector('#health'),
  template: document.querySelector('#card'),
  filterBar: document.querySelector('#filters'),
  liveDot: document.querySelector('#liveDot'),
  clockEl: document.querySelector('#clock'),
  themeButton: document.querySelector('#themeToggle'),
  paletteSelect: document.querySelector('#paletteSelect'),
  settingsBtn: document.querySelector('#settingsBtn'),
  settingsPanel: document.querySelector('#settingsPanel'),
  settingsWrap: document.querySelector('#settingsWrap'),
  pollIntervalSelect: document.querySelector('#pollInterval'),
  defaultFilterSelect: document.querySelector('#defaultFilter'),
  netSvg: document.querySelector('#net'),
  historyEl: document.querySelector('#history'),
  historyMeta: document.querySelector('#historyMeta'),
  contextEl: document.querySelector('#context'),
  contextMeta: document.querySelector('#contextMeta'),
  netDetail: document.querySelector('#netDetail'),
  netFilters: document.querySelector('#netFilters'),
  mainTabs: document.querySelector('#mainTabs'),
  panels: document.querySelectorAll('.mod[data-mod]'),
  moduleBoard: document.querySelector('#moduleBoard'),
  langSelect: document.querySelector('#langSelect'),
};

export const state = {
  filterMode: loadChoice('workerlab-filter', FILTER_OPTIONS, 'alive'),
  pollMs: loadNumber('workerlab-poll-ms', POLL_OPTIONS, 2000),
  pollTimer: null,
  lastAgents: [],
  lastWorkflows: [],
  lastSummary: null,
  lastNetwork: null,
  lastTimeline: [],
  lastContext: null,
  netPos: new Map(),
  netFilterMode: loadChoice('workerlab-net-filter', FILTER_OPTIONS, 'alive'),
  netFocusId: null,
  activeTab: (typeof localStorage !== 'undefined' && localStorage.getItem('workerlab-tab')) || 'flow',
  refreshBusy: false,
  fpStats: '',
  fpNet: '',
  fpFlow: '',
  fpBoard: '',
  fpHistory: '',
  fpContext: '',
  fpFilter: '',
};

export function clearFingerprints() {
  state.fpStats = state.fpNet = state.fpFlow = state.fpBoard = state.fpHistory = state.fpContext = '';
}
