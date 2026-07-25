/** BSW — shared constants (platform config). */
export const ACTIVE_PHASES = new Set(['tool_running', 'thinking', 'waiting_model', 'running', 'responding']);
export const POLL_OPTIONS = new Set([1000, 2000, 5000, 10000]);
export const FILTER_OPTIONS = new Set(['working', 'alive', 'all']);
/** Color presets: VS Code Dark+ (default), status-bar blue, violet accent */
export const PALETTE_OPTIONS = new Set(['xlab', 'drive', 'aurora']);
