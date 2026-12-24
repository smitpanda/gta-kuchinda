/**
 * Local-only game event logger ("log bag") for GTA: Kuchinda — Shri Annapurna Edition.
 *
 * Captures:
 *  - ORDER          : Delivery orders (with Odia customer names, destination, payout, status)
 *  - FOOD_REFILL    : Shri Annapurna Sweets and Snacks hunger/health refills
 *  - SHORTCUT       : Shortcut lane usage
 *  - RESPAWN        : Water body and broken bridge fall/respawn events
 *  - TRAFFIC_POLICE : Traffic lights, police checkpoints, chases, and fines
 *  - ERROR          : Runtime, asset, rendering, or data errors
 *  - SYSTEM         : Lifecycle/session events
 *
 * Everything stays local in memory + localStorage. Players can view/copy recent
 * events or click "Download Local Log" to save `kuchinda-game.log`.
 */

const STORAGE_KEY = 'gta_kuchinda_game_log_v1';
const DEFAULT_MAX_ENTRIES = 500;
const LOG_FILENAME = 'kuchinda-game.log';

const LOG_HEADER_LINES = [
  '# GTA: Kuchinda — Shri Annapurna Edition',
  '# Local Game Event Log (logs/kuchinda-game.log)',
  '# Format: [ISO_TIMESTAMP] [LEVEL] [CATEGORY] message | {json_meta}',
  '# Categories: SYSTEM, ORDER, FOOD_REFILL, SHORTCUT, RESPAWN, TRAFFIC_POLICE, ERROR',
  '# Local-only: downloaded from the in-game log bag (src/utils/gameLogger.js) and read via mcp/kuchinda-log-mcp.js',
  '# ----------------------------------------------------------------------------',
];

export const LOG_CATEGORIES = Object.freeze({
  SYSTEM: 'SYSTEM',
  ORDER: 'ORDER',
  VEHICLE: 'VEHICLE',
  FOOD_REFILL: 'FOOD_REFILL',
  SHORTCUT: 'SHORTCUT',
  RESPAWN: 'RESPAWN',
  TRAFFIC_POLICE: 'TRAFFIC_POLICE',
  ERROR: 'ERROR',
});

const listeners = new Set();

function safeGetStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
  return null;
}

function loadInitialEntries() {
  const storage = safeGetStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

let entries = loadInitialEntries();
let maxEntries = DEFAULT_MAX_ENTRIES;

function persistEntries() {
  const storage = safeGetStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // If quota is hit, trim oldest half and retry once.
    entries = entries.slice(-Math.max(50, Math.floor(maxEntries / 2)));
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // Give up silently to avoid breaking gameplay.
    }
  }
}

function sanitizeMeta(meta) {
  if (meta === undefined || meta === null) return undefined;
  try {
    return JSON.parse(JSON.stringify(meta));
  } catch {
    return { note: String(meta) };
  }
}

export function formatEntry(entry) {
  const base = `[${entry.timestamp}] [${entry.level}] [${entry.category}] ${entry.message}`;
  if (entry.meta && Object.keys(entry.meta).length > 0) {
    return `${base} | ${JSON.stringify(entry.meta)}`;
  }
  return base;
}

export function logEvent(category, message, meta = undefined, level = 'INFO') {
  const entry = {
    timestamp: new Date().toISOString(),
    level: String(level).toUpperCase(),
    category: String(category).toUpperCase(),
    message: String(message),
    meta: sanitizeMeta(meta),
  };

  entries.push(entry);
  if (entries.length > maxEntries) {
    entries = entries.slice(-maxEntries);
  }

  persistEntries();
  for (const listener of listeners) {
    try {
      listener(entry, entries);
    } catch {
      // Do not let UI subscribers break logging.
    }
  }
  return entry;
}

export function logSystem(message, meta) {
  return logEvent(LOG_CATEGORIES.SYSTEM, message, meta, 'INFO');
}

export function logOrder(status, details = {}) {
  const customer = details.customerName || 'Unknown Customer';
  const destination = details.destinationName || details.destinationId || 'Unknown Spot';
  const itemText = Array.isArray(details.items) ? details.items.join(', ') : details.items;
  const parts = [`Order ${status} for ${customer}`, `to ${destination}`];
  if (itemText) parts.push(`(${itemText})`);

  return logEvent(
    LOG_CATEGORIES.ORDER,
    parts.join(' '),
    {
      orderId: details.orderId,
      status,
      customerName: customer,
      customerLocale: details.customerLocale || 'Odia',
      destinationId: details.destinationId,
      destinationName: destination,
      items: details.items,
      payout: details.payout,
      timeTakenSec: details.timeTakenSec,
    },
    'INFO'
  );
}

export function logVehicle(action, details = {}) {
  const vehicleName = details.vehicleName || details.vehicleId || 'Vehicle';
  const label = action === 'enter' ? 'Entered' : action === 'exit' ? 'Exited' : action;
  return logEvent(
    LOG_CATEGORIES.VEHICLE,
    `${label} ${vehicleName}`,
    {
      action,
      vehicleId: details.vehicleId,
      vehicleName,
      category: details.category,
      coords: details.coords,
      wasNpc: details.wasNpc,
    },
    'INFO'
  );
}

export function logFoodRefill(details = {}) {
  const hungerBefore = details.hungerBefore;
  const hungerAfter = details.hungerAfter ?? 100;
  const healthAfter = details.healthAfter;
  return logEvent(
    LOG_CATEGORIES.FOOD_REFILL,
    'Food/health refill at Shri Annapurna Sweets and Snacks',
    {
      placeId: details.placeId || 'shri_annapurna_sweets_snacks',
      item: details.item,
      cost: details.cost,
      hungerBefore,
      hungerAfter,
      healthBefore: details.healthBefore,
      healthAfter,
    },
    'INFO'
  );
}

export function logShortcut(details = {}) {
  const name = details.shortcutName || details.shortcutId || 'Unnamed Shortcut';
  return logEvent(
    LOG_CATEGORIES.SHORTCUT,
    `Used shortcut: ${name}`,
    {
      shortcutId: details.shortcutId,
      shortcutName: name,
      vehicleType: details.vehicleType,
      timeSavedSec: details.timeSavedSec,
    },
    'INFO'
  );
}

export function logRespawn(details = {}) {
  const hazardType = details.hazardType || 'unknown';
  const hazardName = details.hazardName || details.hazardId || hazardType;
  const reason =
    details.reason ||
    (hazardType === 'broken_suspension_bridge'
      ? 'Vehicle fell through broken bridge gap'
      : 'Vehicle fell into water body');

  return logEvent(
    LOG_CATEGORIES.RESPAWN,
    `${reason} (${hazardName})`,
    {
      hazardType,
      hazardId: details.hazardId,
      hazardName,
      coords: details.coords,
      respawnCoords: details.respawnCoords,
      penalty: details.penalty,
    },
    'WARN'
  );
}

export function logTrafficPolice(event, details = {}) {
  const location = details.locationName || details.locationId || 'Kuchinda';
  return logEvent(
    LOG_CATEGORIES.TRAFFIC_POLICE,
    `${event} at ${location}`,
    {
      event,
      locationId: details.locationId,
      locationName: location,
      signalState: details.signalState,
      fine: details.fine,
      wantedLevel: details.wantedLevel,
    },
    details.level || 'INFO'
  );
}

export function logError(error, context = {}) {
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack : undefined;
  return logEvent(
    LOG_CATEGORIES.ERROR,
    message,
    {
      ...context,
      ...(stack ? { stack: stack.split('\n').slice(0, 4).join(' | ') } : {}),
    },
    'ERROR'
  );
}

export function getRecentEvents(limit = 50, category = null) {
  const filtered = category
    ? entries.filter((e) => e.category === String(category).toUpperCase())
    : entries;
  if (!limit || limit <= 0) return [...filtered];
  return filtered.slice(-limit);
}

export function getFormattedLog(options = {}) {
  const { limit = 0, category = null, includeHeader = true } = options;
  const lines = includeHeader ? [...LOG_HEADER_LINES] : [];
  for (const entry of getRecentEvents(limit, category)) {
    lines.push(formatEntry(entry));
  }
  return `${lines.join('\n')}\n`;
}

export function clearLog() {
  entries = [];
  persistEntries();
  for (const listener of listeners) {
    try {
      listener(null, entries);
    } catch {
      // Ignore subscriber errors.
    }
  }
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setMaxEntries(limit) {
  const parsed = Number(limit);
  if (Number.isFinite(parsed) && parsed >= 10) {
    maxEntries = Math.floor(parsed);
    if (entries.length > maxEntries) {
      entries = entries.slice(-maxEntries);
      persistEntries();
    }
  }
}

/**
 * Copies recent events to clipboard (falls back to a temporary textarea).
 */
export async function copyRecentEvents(limit = 50, category = null) {
  const text = getFormattedLog({ limit, category, includeHeader: false }).trim();
  if (!text) return false;

  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy copy path.
    }
  }

  if (typeof document !== 'undefined') {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  }

  return false;
}

/**
 * Saves `kuchinda-game.log` locally.
 * Uses File System Access API when available (letting the user save straight into
 * `<project>/logs/kuchinda-game.log`), and falls back to a standard file download.
 */
export async function downloadLocalLog(options = {}) {
  const { filename = LOG_FILENAME, useSavePicker = true } = options;
  const content = getFormattedLog({ includeHeader: true });

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('downloadLocalLog requires a browser environment.');
  }

  if (useSavePicker && typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [
          {
            description: 'Log file',
            accept: { 'text/plain': ['.log', '.txt'] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(content);
      await writable.close();
      return { saved: true, method: 'file-system-access', filename: handle.name || filename };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { saved: false, cancelled: true, method: 'file-system-access' };
      }
      // Fall back to anchor download for any non-cancel error.
    }
  }

  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { saved: true, method: 'download', filename };
}

/**
 * Optional lightweight DOM widget providing:
 *  - "Download Local Log"
 *  - "View Recent" toggle drawer
 *  - "Copy Recent"
 *  - "Clear Log"
 */
export function createLogBagWidget(container, options = {}) {
  if (typeof document === 'undefined' || !container) {
    throw new Error('createLogBagWidget requires a DOM container element.');
  }

  const previewLimit = options.previewLimit || 40;
  const root = document.createElement('div');
  root.className = 'kuchinda-log-bag';
  root.style.cssText =
    'font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: #f4f4f5; background: rgba(20, 20, 24, 0.88); border: 1px solid rgba(255,255,255,0.16); border-radius: 8px; padding: 8px; max-width: 420px;';

  const bar = document.createElement('div');
  bar.style.cssText = 'display: flex; flex-wrap: wrap; gap: 6px; align-items: center;';

  const makeButton = (label, bg) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.style.cssText = `cursor: pointer; border: 1px solid rgba(255,255,255,0.2); border-radius: 5px; padding: 5px 8px; font-size: 11px; color: #fff; background: ${bg};`;
    return btn;
  };

  const downloadBtn = makeButton('Download Local Log', '#d97706');
  const viewBtn = makeButton('View Recent', '#27272a');
  const copyBtn = makeButton('Copy Recent', '#27272a');
  const clearBtn = makeButton('Clear', '#3f1d1d');
  const statusEl = document.createElement('span');
  statusEl.style.cssText = 'font-size: 11px; color: #a1a1aa; margin-left: auto;';

  const preview = document.createElement('pre');
  preview.style.cssText =
    'display: none; margin: 8px 0 0; max-height: 220px; overflow: auto; white-space: pre-wrap; word-break: break-word; background: #09090b; border: 1px solid rgba(255,255,255,0.12); border-radius: 6px; padding: 8px; line-height: 1.4;';

  const renderPreview = () => {
    statusEl.textContent = `${entries.length} event${entries.length === 1 ? '' : 's'}`;
    if (preview.style.display === 'block') {
      const text = getFormattedLog({ limit: previewLimit, includeHeader: false }).trim();
      preview.textContent = text || '(no events logged yet)';
    }
  };

  downloadBtn.addEventListener('click', async () => {
    const result = await downloadLocalLog({ filename: LOG_FILENAME });
    if (result.cancelled) {
      statusEl.textContent = 'Save cancelled';
    } else {
      statusEl.textContent = `Saved ${result.filename}`;
    }
  });

  viewBtn.addEventListener('click', () => {
    const opening = preview.style.display === 'none';
    preview.style.display = opening ? 'block' : 'none';
    viewBtn.textContent = opening ? 'Hide Recent' : 'View Recent';
    renderPreview();
  });

  copyBtn.addEventListener('click', async () => {
    const ok = await copyRecentEvents(previewLimit);
    statusEl.textContent = ok ? 'Copied recent events' : 'Nothing to copy';
  });

  clearBtn.addEventListener('click', () => {
    clearLog();
    statusEl.textContent = 'Log cleared';
  });

  bar.append(downloadBtn, viewBtn, copyBtn, clearBtn, statusEl);
  root.append(bar, preview);
  container.appendChild(root);

  const unsubscribe = subscribe(renderPreview);
  renderPreview();

  return {
    element: root,
    destroy() {
      unsubscribe();
      root.remove();
    },
  };
}

export const gameLogger = {
  CATEGORIES: LOG_CATEGORIES,
  logEvent,
  logSystem,
  logOrder,
  logVehicle,
  logFoodRefill,
  logShortcut,
  logRespawn,
  logTrafficPolice,
  logError,
  getRecentEvents,
  getFormattedLog,
  copyRecentEvents,
  downloadLocalLog,
  clearLog,
  subscribe,
  setMaxEntries,
  createLogBagWidget,
};

export default gameLogger;
