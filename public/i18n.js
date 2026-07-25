/** WorkerLab UI i18n — Vietnamese + English */

export const LANGS = ['vi', 'en'];
const STORAGE_KEY = 'workerlab-lang';

const MESSAGES = {
  vi: {
    doc_title: 'WorkerLab — Theo dõi agent',
    brand_tagline: 'Agent local · Settings để đổi theme / poll',
    brand_badge: 'Monitor',
    brand_logo_alt: 'XLab',
    health_connecting: 'Đang kết nối…',
    health_live: 'Live',
    health_offline: 'Mất kết nối',
    clock_title: 'Giờ máy',
    live_meta_title: 'Trạng thái kết nối Python/probe',
    settings_aria: 'Cài đặt',
    settings_title: 'Cài đặt',
    settings_head: 'Cài đặt',
    settings_theme: 'Giao diện',
    settings_palette: 'Bảng màu',
    sidebar_title: 'EXPLORER',
    sidebar_metrics: 'METRICS',
    sidebar_details: 'DETAILS',
    sidebar_detail_empty: 'Chọn một node trên sơ đồ',
    sidebar_collapse: 'Thu gọn',
    sidebar_expand: 'Mở rộng',
    sidebar_collapse_tip: 'Thu gọn sidebar trái',
    sidebar_expand_tip: 'Mở rộng sidebar trái',
    settings_poll: 'Làm mới mỗi',
    settings_filter: 'Lọc mặc định',
    settings_lang: 'Ngôn ngữ',
    theme_light: 'Sáng',
    theme_dark: 'Tối',
    palette_xlab: 'VS Code Dark+',
    palette_drive: 'VS Code Blue',
    palette_aurora: 'VS Code Violet',
    poll_1s: '1 giây',
    poll_2s: '2 giây',
    poll_5s: '5 giây',
    poll_10s: '10 giây',
    filter_alive: 'Đang mở',
    filter_working: 'Đang làm',
    filter_all: 'Tất cả',
    filter_alive_title: 'Phiên mở hoặc process còn chạy',
    filter_working_title: 'Đang nghĩ / gọi tool / trả lời',
    filter_all_title: 'Cả agent nghỉ / chưa mở',
    tabs_aria: 'Chọn khung xem',
    tab_flow: 'Live',
    tab_net: 'Sơ đồ',
    tab_more: 'Thêm',
    tab_history: 'Lịch sử',
    tab_board: 'Phiên',
    tab_context: 'Tham chiếu',
    tab_flow_tip: 'Live — luồng agent đang chạy (phím 1)',
    tab_board_tip: 'Phiên — thẻ session / workflow (phím 2)',
    tab_net_tip: 'Sơ đồ — mạng agent · model · tool (phím 3)',
    tab_history_tip: 'Lịch sử — timeline gọi tool (phím 4)',
    tab_context_tip: 'Tham chiếu — MCP · skill · rule · plugin (phím 5)',
    tab_key: 'Phím',
    settings_tip: 'Cài đặt theme, poll, ngôn ngữ',
    zoom_out_tip: 'Thu nhỏ sơ đồ',
    zoom_in_tip: 'Phóng to sơ đồ',
    zoom_reset_tip: 'Đặt lại zoom 100%',
    mod_hint: 'Tab = 1 màn · Bố cục = kéo/resize module',
    mod_drag: 'Kéo đổi vị trí',
    mod_layout: 'Bố cục',
    mod_layout_title: 'Hiện tất cả module để kéo và đổi kích thước',
    mod_max: 'Mở full màn',
    flow_h2: 'Live',
    flow_p: 'Agent · trạng thái · tool',
    filters_aria: 'Lọc',
    flow_col_who: 'Ai',
    flow_col_doing: 'Làm gì',
    flow_col_touch: 'Chạm',
    net_h2: 'Sơ đồ',
    net_p: 'Agent → Model → Thư mục → Process',
    net_svg_aria: 'Sơ đồ kết nối agent',
    net_filters_aria: 'Lọc sơ đồ',
    net_zoom_aria: 'Phóng to / thu nhỏ sơ đồ',
    legend_mcp_ref: 'MCP / REF',
    detail_owner: 'Agent',
    detail_inventory: 'Danh sách',
    detail_expand: 'Phóng to',
    detail_collapse: 'Thu gọn',
    detail_restore: 'Khôi phục',
    detail_id: 'ID',
    detail_agent_id: 'Agent ID',
    detail_alive: 'Alive',
    detail_process_alive: 'Process',
    detail_active: 'Active',
    detail_installed: 'Installed',
    detail_enabled: 'Enabled',
    detail_yes: 'Có',
    detail_no: 'Không',
    detail_thinking: 'Thinking',
    detail_model: 'Model',
    detail_cwd: 'CWD',
    detail_transport: 'Transport',
    detail_pids: 'PIDs',
    detail_count: 'Số lượng',
    detail_source: 'Source',
    detail_updated: 'Updated',
    detail_phase_raw: 'Phase',
    detail_tools_now: 'Tools đang dùng',
    detail_tools_recent: 'Tools gần đây',
    detail_file_content: 'Nội dung file',
    detail_file_pick: 'Nội dung (chọn mục)',
    detail_file_loading: 'Đang tải…',
    detail_file_click: 'Chọn mục để xem nội dung',
    detail_file_truncated: 'Đã cắt bớt',
    detail_file_error: 'Không đọc được file',
    detail_skill_selected: 'Skill đã chọn',
    detail_skill_pick_hint: 'Bấm một skill trong danh sách để xem chi tiết',
    detail_skill_body: 'Nội dung SKILL.md',
    detail_scope: 'Scope',
    detail_has_skill_md: 'SKILL.md',
    history_h2: 'Lịch sử tool',
    history_p: 'Giờ · agent · tool',
    board_h2: 'Phiên',
    board_p: 'Thẻ phiên',
    context_h2: 'Tham chiếu CLI',
    context_p: 'MCP · skill · rule · plugin',
    phase_tool_running: 'Đang gọi tool',
    phase_thinking: 'Đang nghĩ',
    phase_waiting_model: 'Chờ model',
    phase_running: 'Đang chạy',
    phase_responding: 'Đang trả lời',
    phase_idle: 'Nghỉ',
    phase_unknown: 'Chưa rõ',
    phase_short_thinking: 'NGHĨ',
    phase_short_waiting: 'CHỜ',
    phase_short_running: 'CHẠY',
    phase_short_responding: 'TRẢ LỜI',
    phase_short_idle: 'NGHỈ',
    kind_agent: 'Agent',
    kind_model: 'Model AI',
    kind_workspace: 'Thư mục',
    kind_tool: 'Tool',
    kind_terminal: 'Terminal',
    kind_file: 'File',
    kind_web: 'Web',
    kind_mcp: 'MCP',
    kind_browser: 'Trình duyệt',
    kind_process: 'Process',
    legend_agent: 'Agent',
    legend_model: 'Model',
    legend_workspace: 'Thư mục',
    legend_tool: 'Tool',
    legend_process: 'Process',
    legend_mcp: 'MCP',
    legend_skill: 'Skill',
    legend_plugin: 'Plugin',
    legend_rule: 'Rule',
    live_direct: 'Trực tiếp',
    live_process: 'Process',
    live_idle: 'Nghỉ',
    time_unknown: 'Không rõ',
    time_sec_ago: '{n} giây trước',
    time_min_ago: '{n} phút trước',
    time_hr_ago: '{n} giờ trước',
    stat_agents: 'Agent',
    stat_agents_tip: 'Số loại agent thấy trên máy',
    stat_sessions: 'Phiên live',
    stat_sessions_tip: 'Phiên chat còn mở',
    stat_working: 'Đang làm',
    stat_working_tip: 'Đang nghĩ / gọi tool / trả lời',
    stat_tools: 'Tool gần đây',
    stat_tools_tip: 'Số tool khác nhau vừa dùng',
    empty_working: 'Hiện không ai đang làm việc.\nThử lọc “Đang mở” hoặc mở một phiên Grok/Hermes.',
    empty_all: 'Chưa thấy agent nào trên máy này.',
    empty_alive: 'Không có phiên đang mở.\nMở Grok/Hermes hoặc chọn “Tất cả”.',
    empty_board: 'Không có phiên để hiện.\nĐổi bộ lọc ở tab Hoạt động (Đang mở / Đang làm / Tất cả).',
    empty_history: 'Chưa có lịch sử tool.\nKhi Grok/Hermes gọi tool, danh sách sẽ hiện ở đây (mới nhất trên cùng).',
    empty_context: 'Chưa đọc được context agent.\nKiểm tra ~/.grok/config.toml và workerlab context.',
    no_title: 'Không có tiêu đề',
    no_touch: 'Chưa chạm tool / model',
    no_activity: 'Chưa có hoạt động gần đây',
    no_tools: 'Chưa ghi tool',
    using: 'Đang dùng',
    calling: 'Đang gọi',
    recent: 'Gần đây',
    just_called: 'Vừa gọi',
    updated: 'Cập nhật {ago}',
    session: 'Phiên',
    model_chip: 'Model · {name}',
    workspace_chip: 'Thư mục · {name}',
    hist_none: 'Chưa có',
    hist_none_log: 'Chưa có log tool',
    hist_count: '{n} lần gọi · mới nhất {ago}',
    hist_col_time: 'Giờ',
    hist_col_who: 'Ai',
    hist_col_tool: 'Tool',
    hist_col_session: 'Phiên làm gì',
    hist_col_dur: 'Mất bao lâu',
    hist_col_ok: 'KQ',
    hist_ok: 'Xong',
    hist_fail: 'Lỗi',
    hist_call: 'Gọi',
    hist_time_unknown: 'Không rõ thời gian',
    ctx_loading: 'Đang tải…',
    ctx_summary: 'Model {model} · MCP {mcpOn}/{mcpTotal} bật · {skills} skill · {rules} rule · {workflows} workflow',
    ctx_mcp_on: '{on}/{total} bật',
    ctx_empty_chip: 'Trống',
    ctx_on: 'bật',
    ctx_off: 'tắt',
    net_empty: 'Chưa có agent · mở phiên Grok/Hermes',
    net_empty_working: 'Không ai đang làm · thử lọc “Đang mở”',
    col_agent: 'AGENT',
    col_model: 'MODEL',
    col_workspace: 'THƯ MỤC',
    col_process: 'PROCESS',
    col_tool: 'TOOL',
    col_mcp: 'MCP / REF',
    detail_kind: 'Loại',
    detail_name: 'Tên',
    detail_status: 'Trạng thái',
    detail_info: 'Chi tiết',
    detail_title: 'Tiêu đề',
    detail_path: 'Path',
    detail_session: 'Session',
    detail_clear: 'Bỏ chọn (Esc)',
    detail_links: 'Liên kết',
    lang_vi: 'Tiếng Việt',
    lang_en: 'English',
  },
  en: {
    doc_title: 'WorkerLab — Agent monitor',
    brand_tagline: 'Local agents · Settings for theme / poll',
    brand_badge: 'Monitor',
    brand_logo_alt: 'XLab',
    health_connecting: 'Connecting…',
    health_live: 'Live',
    health_offline: 'Disconnected',
    clock_title: 'Local time',
    live_meta_title: 'Python/probe connection status',
    settings_aria: 'Settings',
    settings_title: 'Settings',
    settings_head: 'Settings',
    settings_theme: 'Theme',
    settings_palette: 'Palette',
    sidebar_title: 'EXPLORER',
    sidebar_metrics: 'METRICS',
    sidebar_details: 'DETAILS',
    sidebar_detail_empty: 'Select a node on the map',
    sidebar_collapse: 'Collapse',
    sidebar_expand: 'Expand',
    sidebar_collapse_tip: 'Collapse left sidebar',
    sidebar_expand_tip: 'Expand left sidebar',
    settings_poll: 'Refresh every',
    settings_filter: 'Default filter',
    settings_lang: 'Language',
    theme_light: 'Light',
    theme_dark: 'Dark',
    palette_xlab: 'VS Code Dark+',
    palette_drive: 'VS Code Blue',
    palette_aurora: 'VS Code Violet',
    poll_1s: '1 second',
    poll_2s: '2 seconds',
    poll_5s: '5 seconds',
    poll_10s: '10 seconds',
    filter_alive: 'Open',
    filter_working: 'Working',
    filter_all: 'All',
    filter_alive_title: 'Open sessions or running processes',
    filter_working_title: 'Thinking / calling tools / responding',
    filter_all_title: 'Include idle / unopened agents',
    tabs_aria: 'View panels',
    tab_flow: 'Live',
    tab_net: 'Map',
    tab_more: 'More',
    tab_history: 'History',
    tab_board: 'Sessions',
    tab_context: 'References',
    tab_flow_tip: 'Live — running agent stream (key 1)',
    tab_board_tip: 'Sessions — session / workflow cards (key 2)',
    tab_net_tip: 'Map — agent · model · tool network (key 3)',
    tab_history_tip: 'History — tool call timeline (key 4)',
    tab_context_tip: 'References — MCP · skill · rule · plugin (key 5)',
    tab_key: 'Key',
    settings_tip: 'Settings: theme, poll, language',
    zoom_out_tip: 'Zoom map out',
    zoom_in_tip: 'Zoom map in',
    zoom_reset_tip: 'Reset zoom to 100%',
    mod_hint: 'Tab = 1 screen · Layout = drag/resize modules',
    mod_drag: 'Drag to move',
    mod_layout: 'Layout',
    mod_layout_title: 'Show all modules to drag and resize',
    mod_max: 'Open full screen',
    flow_h2: 'Live',
    flow_p: 'Agent · status · tools',
    filters_aria: 'Filter',
    flow_col_who: 'Who',
    flow_col_doing: 'Doing',
    flow_col_touch: 'Touch',
    net_h2: 'Map',
    net_p: 'Agent → Model → Folder → Process',
    net_svg_aria: 'Agent connection map',
    net_filters_aria: 'Filter map',
    net_zoom_aria: 'Zoom map in / out',
    legend_mcp_ref: 'MCP / REF',
    detail_owner: 'Agent',
    detail_inventory: 'Inventory',
    detail_expand: 'Expand',
    detail_collapse: 'Collapse',
    detail_restore: 'Restore',
    detail_id: 'ID',
    detail_agent_id: 'Agent ID',
    detail_alive: 'Alive',
    detail_process_alive: 'Process',
    detail_active: 'Active',
    detail_installed: 'Installed',
    detail_enabled: 'Enabled',
    detail_yes: 'Yes',
    detail_no: 'No',
    detail_thinking: 'Thinking',
    detail_model: 'Model',
    detail_cwd: 'CWD',
    detail_transport: 'Transport',
    detail_pids: 'PIDs',
    detail_count: 'Count',
    detail_source: 'Source',
    detail_updated: 'Updated',
    detail_phase_raw: 'Phase',
    detail_tools_now: 'Tools in use',
    detail_tools_recent: 'Recent tools',
    detail_file_content: 'File content',
    detail_file_pick: 'Content (pick item)',
    detail_file_loading: 'Loading…',
    detail_file_click: 'Pick an item to view content',
    detail_file_truncated: 'Truncated',
    detail_file_error: 'Could not read file',
    detail_skill_selected: 'Selected skill',
    detail_skill_pick_hint: 'Click a skill in the list to view details',
    detail_skill_body: 'SKILL.md content',
    detail_scope: 'Scope',
    detail_has_skill_md: 'SKILL.md',
    net_filters_aria: 'Filter map',
    history_h2: 'Tool history',
    history_p: 'Time · agent · tool',
    board_h2: 'Sessions',
    board_p: 'Session cards',
    context_h2: 'CLI references',
    context_p: 'MCP · skill · rule · plugin',
    phase_tool_running: 'Calling tool',
    phase_thinking: 'Thinking',
    phase_waiting_model: 'Waiting model',
    phase_running: 'Running',
    phase_responding: 'Responding',
    phase_idle: 'Idle',
    phase_unknown: 'Unknown',
    phase_short_thinking: 'THINK',
    phase_short_waiting: 'WAIT',
    phase_short_running: 'RUN',
    phase_short_responding: 'REPLY',
    phase_short_idle: 'IDLE',
    kind_agent: 'Agent',
    kind_model: 'AI model',
    kind_workspace: 'Folder',
    kind_tool: 'Tool',
    kind_terminal: 'Terminal',
    kind_file: 'File',
    kind_web: 'Web',
    kind_mcp: 'MCP',
    kind_browser: 'Browser',
    kind_process: 'Process',
    legend_agent: 'Agent',
    legend_model: 'Model',
    legend_workspace: 'Folder',
    legend_tool: 'Tool',
    legend_process: 'Process',
    legend_mcp: 'MCP',
    legend_skill: 'Skill',
    legend_plugin: 'Plugin',
    legend_rule: 'Rule',
    live_direct: 'Live',
    live_process: 'Process',
    live_idle: 'Idle',
    time_unknown: 'Unknown',
    time_sec_ago: '{n}s ago',
    time_min_ago: '{n}m ago',
    time_hr_ago: '{n}h ago',
    stat_agents: 'Agents',
    stat_agents_tip: 'Agent types seen on this machine',
    stat_sessions: 'Live sessions',
    stat_sessions_tip: 'Open chat sessions',
    stat_working: 'Working',
    stat_working_tip: 'Thinking / tools / responding',
    stat_tools: 'Recent tools',
    stat_tools_tip: 'Distinct tools used recently',
    empty_working: 'Nobody is working right now.\nTry “Open” or start a Grok/Hermes session.',
    empty_all: 'No agents found on this machine.',
    empty_alive: 'No open sessions.\nOpen Grok/Hermes or choose “All”.',
    empty_board: 'No sessions to show.\nChange the Activity filter (Open / Working / All).',
    empty_history: 'No tool history yet.\nWhen Grok/Hermes calls tools, they appear here (newest on top).',
    empty_context: 'Could not read agent context.\nCheck ~/.grok/config.toml and workerlab context.',
    no_title: 'Untitled',
    no_touch: 'No tool / model touch yet',
    no_activity: 'No recent activity',
    no_tools: 'No tools recorded',
    using: 'Using',
    calling: 'Calling',
    recent: 'Recent',
    just_called: 'Just called',
    updated: 'Updated {ago}',
    session: 'Session',
    model_chip: 'Model · {name}',
    workspace_chip: 'Folder · {name}',
    hist_none: 'None',
    hist_none_log: 'No tool log yet',
    hist_count: '{n} calls · latest {ago}',
    hist_col_time: 'Time',
    hist_col_who: 'Who',
    hist_col_tool: 'Tool',
    hist_col_session: 'Session',
    hist_col_dur: 'Duration',
    hist_col_ok: 'OK',
    hist_ok: 'Done',
    hist_fail: 'Fail',
    hist_call: 'Call',
    hist_time_unknown: 'Unknown time',
    ctx_loading: 'Loading…',
    ctx_summary: 'Model {model} · MCP {mcpOn}/{mcpTotal} on · {skills} skills · {rules} rules · {workflows} workflows',
    ctx_mcp_on: '{on}/{total} on',
    ctx_empty_chip: 'Empty',
    ctx_on: 'on',
    ctx_off: 'off',
    net_empty: 'No agents to map · open a Grok / Hermes session',
    net_empty_working: 'Nobody working · try “Open” filter',
    col_agent: 'AGENT',
    col_model: 'MODEL',
    col_workspace: 'FOLDER',
    col_process: 'PROCESS',
    col_tool: 'TOOL',
    col_mcp: 'MCP / REF',
    detail_kind: 'Kind',
    detail_name: 'Name',
    detail_status: 'Status',
    detail_info: 'Detail',
    detail_title: 'Title',
    detail_path: 'Path',
    detail_session: 'Session',
    detail_clear: 'Clear selection (Esc)',
    detail_links: 'Links',
    lang_vi: 'Tiếng Việt',
    lang_en: 'English',
  },
};

function detectLang() {
  try {
    const saved = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (LANGS.includes(saved)) return saved;
  } catch {
    /* ignore */
  }
  try {
    const nav = (globalThis.navigator?.language || globalThis.navigator?.userLanguage || 'en').toLowerCase();
    if (nav.startsWith('vi')) return 'vi';
  } catch {
    /* ignore */
  }
  return 'en';
}

/** @type {'vi'|'en'} */
export let lang = detectLang();

export function t(key, vars) {
  const table = MESSAGES[lang] || MESSAGES.en;
  let s = table[key] ?? MESSAGES.en[key] ?? key;
  if (vars && typeof vars === 'object') {
    for (const [k, v] of Object.entries(vars)) {
      s = s.replaceAll(`{${k}}`, String(v));
    }
  }
  return s;
}

export function localeTag() {
  return lang === 'vi' ? 'vi-VN' : 'en-US';
}

export function setLang(next) {
  if (!LANGS.includes(next) || next === lang) return false;
  lang = next;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, next);
  } catch {
    /* ignore */
  }
  if (globalThis.document?.documentElement) {
    globalThis.document.documentElement.lang = next === 'vi' ? 'vi' : 'en';
  }
  return true;
}

/** Apply data-i18n / data-i18n-title / data-i18n-tip / data-i18n-aria on DOM */
export function applyDomI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.getAttribute('data-i18n');
    if (!key) return;
    const val = t(key);
    if (node.tagName === 'OPTION' || node.tagName === 'TITLE') {
      node.textContent = val;
    } else if (node.children.length === 0) {
      node.textContent = val;
    } else {
      // Prefer dedicated text node so icons/counts are preserved (activity bar)
      const span = node.querySelector('[data-i18n-text], .tab-label');
      if (span) span.textContent = val;
      else if (!node.querySelector('svg, img, .ab-icon, .tab-count')) node.textContent = val;
    }
  });
  root.querySelectorAll('[data-i18n-title]').forEach((node) => {
    const key = node.getAttribute('data-i18n-title');
    if (key) node.setAttribute('title', t(key));
  });
  // Hover tip (CSS attr) — also mirror to title for a11y fallback
  root.querySelectorAll('[data-i18n-tip]').forEach((node) => {
    const key = node.getAttribute('data-i18n-tip');
    if (!key) return;
    const val = t(key);
    node.setAttribute('data-tip', val);
    if (!node.getAttribute('data-i18n-title')) node.setAttribute('title', val);
  });
  root.querySelectorAll('[data-i18n-aria]').forEach((node) => {
    const key = node.getAttribute('data-i18n-aria');
    if (key) node.setAttribute('aria-label', t(key));
  });
  root.querySelectorAll('[data-i18n-html]').forEach((node) => {
    const key = node.getAttribute('data-i18n-html');
    if (key) node.innerHTML = t(key);
  });
  if (globalThis.document) globalThis.document.title = t('doc_title');
}

export function phaseLabel(phase) {
  const map = {
    tool_running: 'phase_tool_running',
    thinking: 'phase_thinking',
    waiting_model: 'phase_waiting_model',
    running: 'phase_running',
    responding: 'phase_responding',
    idle: 'phase_idle',
    unknown: 'phase_unknown',
  };
  return t(map[phase] || 'phase_unknown');
}

export function phaseShort(phase) {
  const map = {
    tool_running: 'TOOL',
    thinking: t('phase_short_thinking'),
    waiting_model: t('phase_short_waiting'),
    running: t('phase_short_running'),
    responding: t('phase_short_responding'),
    idle: t('phase_short_idle'),
    unknown: '?',
  };
  return map[phase] || phase || '?';
}

export function kindLabel(kind) {
  const map = {
    agent: 'kind_agent',
    model: 'kind_model',
    workspace: 'kind_workspace',
    tool: 'kind_tool',
    terminal: 'kind_terminal',
    file: 'kind_file',
    web: 'kind_web',
    mcp: 'kind_mcp',
    browser: 'kind_browser',
    process: 'kind_process',
  };
  return t(map[kind] || 'kind_tool');
}
