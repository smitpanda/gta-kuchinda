#!/usr/bin/env node
/**
 * Minimal zero-dependency local MCP stdio server for GTA: Kuchinda.
 *
 * Exposes read-only tools over JSON-RPC 2.0 (newline-delimited stdio) for:
 *  - logs/kuchinda-game.log
 *  - src/data/kuchinda_places.json
 *
 * No external npm dependencies required. Runs directly with `node mcp/kuchinda-log-mcp.js`.
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROJECT_ROOT = path.resolve(process.env.KUCHINDA_PROJECT_ROOT || path.join(__dirname, '..'));
const LOG_PATH = resolveInsideRoot(path.join('logs', 'kuchinda-game.log'));
const PLACES_PATH = resolveInsideRoot(path.join('src', 'data', 'kuchinda_places.json'));

const SERVER_INFO = {
  name: 'gta-kuchinda-log-mcp',
  version: '1.0.0',
};

const SUPPORTED_PROTOCOL_VERSION = '2025-03-26';

function resolveInsideRoot(relativePath) {
  const fullPath = path.resolve(PROJECT_ROOT, relativePath);
  const rootWithSep = PROJECT_ROOT.endsWith(path.sep) ? PROJECT_ROOT : PROJECT_ROOT + path.sep;
  if (fullPath !== PROJECT_ROOT && !fullPath.startsWith(rootWithSep)) {
    throw new Error(`Path escapes project root: ${relativePath}`);
  }
  return fullPath;
}

const TOOLS = [
  {
    name: 'read_game_log',
    description:
      'Read logs/kuchinda-game.log from the local gta-kuchinda project with optional tail limit, category filter, and substring search.',
    inputSchema: {
      type: 'object',
      properties: {
        tailLines: {
          type: 'integer',
          minimum: 1,
          maximum: 2000,
          description: 'Return only the last N matching lines (default: 200).',
        },
        category: {
          type: 'string',
          description:
            'Optional category filter such as SYSTEM, ORDER, VEHICLE, FOOD_REFILL, SHORTCUT, RESPAWN, TRAFFIC_POLICE, or ERROR.',
        },
        search: {
          type: 'string',
          description: 'Optional case-insensitive substring filter.',
        },
        includeComments: {
          type: 'boolean',
          description: 'Include # header comment lines (default: true when no category/search filter is set).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_log_summary',
    description:
      'Summarize logs/kuchinda-game.log: total entries, counts by category and level, file size, modified time, and latest event.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'read_kuchinda_places',
    description:
      'Read src/data/kuchinda_places.json from disk with optional filtering by place type, zone, id, or text search.',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'Exact place id to match.',
        },
        type: {
          type: 'string',
          description: 'Exact place type to match (e.g. hub_restaurant_food_refill, open_field, forest_patch, broken_suspension_bridge).',
        },
        zone: {
          type: 'string',
          description: 'Case-insensitive substring match against place zone.',
        },
        search: {
          type: 'string',
          description: 'Case-insensitive substring match against id, name, type, or zone.',
        },
        includeEnvironment: {
          type: 'boolean',
          description: 'Include environment (waterBodies, bridges, shortcuts) in the output (default: true when unfiltered).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_place_by_id',
    description:
      'Look up a single entry by exact id across places, environment.waterBodies, environment.bridges, and environment.shortcuts.',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'Exact id to find (e.g. shri_annapurna_sweets_snacks, spot_49, kalu_field, broken_jhulta_steel_bridge).',
        },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
];

function readLogLines() {
  if (!fs.existsSync(LOG_PATH)) {
    throw new Error(`Log file not found: ${LOG_PATH}`);
  }
  const raw = fs.readFileSync(LOG_PATH, 'utf8');
  return raw.split(/\r?\n/).filter((line, idx, arr) => !(idx === arr.length - 1 && line === ''));
}

function parseLogLine(line) {
  const match = line.match(/^\[([^\]]+)\]\s+\[([^\]]+)\]\s+\[([^\]]+)\]\s+(.*)$/);
  if (!match) return null;
  return {
    timestamp: match[1],
    level: match[2],
    category: match[3],
    body: match[4],
  };
}

function loadPlacesData() {
  if (!fs.existsSync(PLACES_PATH)) {
    throw new Error(`Places file not found: ${PLACES_PATH}`);
  }
  const raw = fs.readFileSync(PLACES_PATH, 'utf8');
  return JSON.parse(raw);
}

function toolReadGameLog(args = {}) {
  const lines = readLogLines();
  const category = args.category ? String(args.category).trim().toUpperCase() : null;
  const search = args.search ? String(args.search).trim().toLowerCase() : null;
  const includeComments =
    typeof args.includeComments === 'boolean' ? args.includeComments : !category && !search;
  const tailLines =
    Number.isInteger(args.tailLines) && args.tailLines > 0 ? Math.min(args.tailLines, 2000) : 200;

  let filtered = lines.filter((line) => {
    const isComment = line.trimStart().startsWith('#');
    if (isComment) return includeComments;
    if (category) {
      const parsed = parseLogLine(line);
      if (!parsed || parsed.category.toUpperCase() !== category) return false;
    }
    if (search && !line.toLowerCase().includes(search)) return false;
    return true;
  });

  const totalMatched = filtered.length;
  if (filtered.length > tailLines) {
    filtered = filtered.slice(-tailLines);
  }

  return {
    path: LOG_PATH,
    totalMatched,
    returnedLines: filtered.length,
    content: filtered.join('\n'),
  };
}

function toolGetLogSummary() {
  const stat = fs.statSync(LOG_PATH);
  const lines = readLogLines();
  const byCategory = {};
  const byLevel = {};
  let eventCount = 0;
  let lastEvent = null;

  for (const line of lines) {
    const parsed = parseLogLine(line);
    if (!parsed) continue;
    eventCount += 1;
    byCategory[parsed.category] = (byCategory[parsed.category] || 0) + 1;
    byLevel[parsed.level] = (byLevel[parsed.level] || 0) + 1;
    lastEvent = line;
  }

  return {
    path: LOG_PATH,
    sizeBytes: stat.size,
    modifiedAt: stat.mtime.toISOString(),
    totalLines: lines.length,
    eventCount,
    byCategory,
    byLevel,
    lastEvent,
  };
}

function toolReadKuchindaPlaces(args = {}) {
  const data = loadPlacesData();
  const idFilter = args.id ? String(args.id).trim() : null;
  const typeFilter = args.type ? String(args.type).trim() : null;
  const zoneFilter = args.zone ? String(args.zone).trim().toLowerCase() : null;
  const searchFilter = args.search ? String(args.search).trim().toLowerCase() : null;
  const hasFilter = Boolean(idFilter || typeFilter || zoneFilter || searchFilter);
  const includeEnvironment =
    typeof args.includeEnvironment === 'boolean' ? args.includeEnvironment : !hasFilter;

  const places = Array.isArray(data.places) ? data.places : [];
  const matchedPlaces = places.filter((place) => {
    if (idFilter && place.id !== idFilter) return false;
    if (typeFilter && place.type !== typeFilter) return false;
    if (zoneFilter && !String(place.zone || '').toLowerCase().includes(zoneFilter)) return false;
    if (searchFilter) {
      const haystack = `${place.id || ''} ${place.name || ''} ${place.type || ''} ${place.zone || ''}`.toLowerCase();
      if (!haystack.includes(searchFilter)) return false;
    }
    return true;
  });

  const result = {
    path: PLACES_PATH,
    town: data.town,
    district: data.district,
    state: data.state,
    pinCode: data.pinCode,
    totalPlaces: places.length,
    matchedCount: matchedPlaces.length,
    places: matchedPlaces,
  };

  if (includeEnvironment && data.environment) {
    result.environment = data.environment;
  }

  return result;
}

function toolGetPlaceById(args = {}) {
  const id = args.id ? String(args.id).trim() : '';
  if (!id) {
    throw new Error('Missing required argument: id');
  }
  const data = loadPlacesData();

  const pools = [
    ['places', data.places],
    ['environment.waterBodies', data.environment && data.environment.waterBodies],
    ['environment.bridges', data.environment && data.environment.bridges],
    ['environment.shortcuts', data.environment && data.environment.shortcuts],
  ];

  for (const [section, list] of pools) {
    if (!Array.isArray(list)) continue;
    const found = list.find((item) => item && item.id === id);
    if (found) {
      return { found: true, section, item: found };
    }
  }

  return { found: false, id };
}

function executeTool(name, args) {
  switch (name) {
    case 'read_game_log':
      return toolReadGameLog(args);
    case 'get_log_summary':
      return toolGetLogSummary();
    case 'read_kuchinda_places':
      return toolReadKuchindaPlaces(args);
    case 'get_place_by_id':
      return toolGetPlaceById(args);
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function writeMessage(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function sendResult(id, result) {
  writeMessage({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  writeMessage({ jsonrpc: '2.0', id, error: err });
}

function handleMessage(message) {
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    if (message && message.id !== undefined) {
      sendError(message.id, -32600, 'Invalid Request');
    }
    return;
  }

  const { id, method, params } = message;

  // Notifications have no id and expect no response.
  if (id === undefined || id === null) {
    return;
  }

  switch (method) {
    case 'initialize': {
      const requestedVersion =
        params && typeof params.protocolVersion === 'string'
          ? params.protocolVersion
          : SUPPORTED_PROTOCOL_VERSION;
      sendResult(id, {
        protocolVersion: requestedVersion,
        capabilities: {
          tools: {},
        },
        serverInfo: SERVER_INFO,
      });
      return;
    }

    case 'ping':
      sendResult(id, {});
      return;

    case 'tools/list':
      sendResult(id, { tools: TOOLS });
      return;

    case 'tools/call': {
      const name = params && params.name;
      const args = (params && params.arguments) || {};
      if (typeof name !== 'string' || !name) {
        sendError(id, -32602, 'Invalid params: missing tool name');
        return;
      }
      try {
        const output = executeTool(name, args);
        sendResult(id, {
          content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
          isError: false,
        });
      } catch (err) {
        sendResult(id, {
          content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
          isError: true,
        });
      }
      return;
    }

    default:
      sendError(id, -32601, `Method not found: ${method}`);
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    sendError(null, -32700, 'Parse error', err.message);
    return;
  }
  handleMessage(parsed);
});

process.on('uncaughtException', (err) => {
  process.stderr.write(`[gta-kuchinda-log-mcp] ${err.stack || err.message}\n`);
});
