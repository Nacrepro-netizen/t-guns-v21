import { DurableObject } from 'cloudflare:workers';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

const MAX_ROOM_PLAYERS_LIMIT = 16;
const MIN_ROOM_PLAYERS_LIMIT = 2;
const DEFAULT_MAX_PLAYERS = 10;
const STALE_ROOM_MS = 45_000;
const MAX_PLACED_BLOCKS = 60;
const MAX_HIT_IDS = 256;
const MAX_WS_PAYLOAD_BYTES = 8192;
const MIN_STATE_INTERVAL_MS = 35;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS
    }
  });
}

function sanitizeRoomId(raw, fallback = 'arena-1') {
  const cleaned = String(raw || fallback)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 32);
  return cleaned || fallback;
}

function sanitizeMode(raw) {
  const m = String(raw || 'ffa').trim().toLowerCase();
  return m === 'tdm' ? 'tdm' : 'ffa';
}

function clampMaxPlayers(raw) {
  const n = Math.round(Number(raw) || DEFAULT_MAX_PLAYERS);
  return Math.max(MIN_ROOM_PLAYERS_LIMIT, Math.min(MAX_ROOM_PLAYERS_LIMIT, n));
}

function randomCode(len = 4) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < len; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const isWs = request.headers.get('Upgrade')?.toLowerCase() === 'websocket';

    if (path === '/ws' && isWs) {
      const roomId = sanitizeRoomId(url.searchParams.get('room'), 'pub-ffa-main');
      const stub = env.GAME_ROOM.getByName(roomId);
      return stub.fetch(request);
    }

    if (path === '/' || path === '/health') {
      return jsonResponse({
        ok: true,
        game: 'T-GUNS v21',
        engine: 'Cloudflare Workers + SQLite Durable Objects',
        endpoints: ['/api/matchmake', '/api/rooms', '/api/rooms/private', '/ws']
      });
    }

    if (path === '/api/rooms' && request.method === 'GET') {
      try {
        const matchmaker = env.MATCHMAKER.getByName('global');
        const rooms = await matchmaker.listRooms();
        const totalPlayers = rooms.reduce((sum, r) => sum + (Number(r.players) || 0), 0);
        return jsonResponse({ ok: true, rooms, totalPlayers });
      } catch (err) {
        return jsonResponse({ ok: false, error: 'Failed to list rooms' }, 500);
      }
    }

    if (path === '/api/matchmake' && request.method === 'POST') {
      try {
        const body = await request.json().catch(() => ({}));
        const mode = sanitizeMode(body.mode);
        const maxPlayers = clampMaxPlayers(body.maxPlayers);
        const matchmaker = env.MATCHMAKER.getByName('global');
        const match = await matchmaker.findOrCreateMatch(mode, maxPlayers);
        return jsonResponse({ ok: true, ...match });
      } catch (err) {
        return jsonResponse({ ok: false, error: 'Matchmaking failed' }, 500);
      }
    }

    if (path === '/api/rooms/private' && request.method === 'POST') {
      try {
        const matchmaker = env.MATCHMAKER.getByName('global');
        const created = await matchmaker.createPrivateCode();
        return jsonResponse({ ok: true, ...created });
      } catch (err) {
        return jsonResponse({ ok: false, error: 'Could not create private room' }, 500);
      }
    }

    return jsonResponse({ ok: false, error: 'Not found' }, 404);
  }
};

export class Matchmaker extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS public_rooms (
          room_id TEXT PRIMARY KEY,
          mode TEXT NOT NULL,
          players INTEGER NOT NULL,
          max_players INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `);
    });
  }

  pruneStale() {
    const cutoff = Date.now() - STALE_ROOM_MS;
    this.ctx.storage.sql.exec(
      'DELETE FROM public_rooms WHERE updated_at < ? OR players <= 0',
      cutoff
    );
  }

  async listRooms() {
    this.pruneStale();
    const rows = this.ctx.storage.sql
      .exec(
        'SELECT room_id, mode, players, max_players, updated_at FROM public_rooms ORDER BY players DESC, updated_at DESC LIMIT 32'
      )
      .toArray();
    return rows.map((row) => ({
      roomId: row.room_id,
      mode: row.mode,
      players: row.players,
      maxPlayers: row.max_players,
      ts: row.updated_at
    }));
  }

  async findOrCreateMatch(modeRaw = 'ffa', maxPlayersRaw = DEFAULT_MAX_PLAYERS) {
    const mode = sanitizeMode(modeRaw);
    const maxPlayers = clampMaxPlayers(maxPlayersRaw);
    this.pruneStale();

    const row = this.ctx.storage.sql
      .exec(
        'SELECT room_id, mode, players, max_players FROM public_rooms WHERE mode = ? AND players < max_players ORDER BY players DESC, updated_at DESC LIMIT 1',
        mode
      )
      .toArray()[0];

    if (row) {
      return {
        roomId: row.room_id,
        mode: row.mode,
        players: row.players,
        maxPlayers: row.max_players,
        isNew: false
      };
    }

    const roomId = `pub-${mode}-${randomCode(4).toLowerCase()}`;
    const now = Date.now();
    this.ctx.storage.sql.exec(
      `INSERT INTO public_rooms (room_id, mode, players, max_players, updated_at)
       VALUES (?, ?, 0, ?, ?)
       ON CONFLICT(room_id) DO UPDATE SET updated_at = excluded.updated_at`,
      roomId,
      mode,
      maxPlayers,
      now
    );

    return {
      roomId,
      mode,
      players: 0,
      maxPlayers,
      isNew: true
    };
  }

  async upsertRoom(roomIdRaw, modeRaw, playersRaw, maxPlayersRaw) {
    const roomId = sanitizeRoomId(roomIdRaw, '');
    if (!roomId) return;
    const mode = sanitizeMode(modeRaw);
    const players = Math.max(0, Math.round(Number(playersRaw) || 0));
    const maxPlayers = clampMaxPlayers(maxPlayersRaw);

    if (players <= 0) {
      this.ctx.storage.sql.exec('DELETE FROM public_rooms WHERE room_id = ?', roomId);
      return;
    }

    this.ctx.storage.sql.exec(
      `INSERT INTO public_rooms (room_id, mode, players, max_players, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(room_id) DO UPDATE SET
         mode = excluded.mode,
         players = excluded.players,
         max_players = excluded.max_players,
         updated_at = excluded.updated_at`,
      roomId,
      mode,
      players,
      maxPlayers,
      Date.now()
    );
  }

  async createPrivateCode() {
    const suffix = randomCode(4);
    const code = `TG-${suffix}`;
    return {
      code,
      roomId: code.toLowerCase()
    };
  }
}

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.hitIds = [];
    this.hitIdSet = new Set();
    this.sharedVars = new Map();
    this.placedBlocks = [];
  }

  _recordHitId(hitId) {
    if (!hitId) return true;
    if (this.hitIdSet.has(hitId)) return false;
    this.hitIdSet.add(hitId);
    this.hitIds.push(hitId);
    if (this.hitIds.length > MAX_HIT_IDS) {
      const oldest = this.hitIds.shift();
      this.hitIdSet.delete(oldest);
    }
    return true;
  }

  _broadcast(raw, excludeWs = null) {
    for (const sock of this.ctx.getWebSockets()) {
      if (sock === excludeWs) continue;
      try {
        sock.send(raw);
      } catch (_) {}
    }
  }

  _syncMatchmaker(room, mode, count, maxPlayers, isPublic) {
    if (!isPublic) return;
    try {
      const stub = this.env.MATCHMAKER.getByName('global');
      this.ctx.waitUntil(stub.upsertRoom(room, mode, count, maxPlayers));
    } catch (_) {}
  }

  async fetch(request) {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return jsonResponse({ ok: false, error: 'WebSocket required' }, 426);
    }

    const url = new URL(request.url);
    const room = sanitizeRoomId(url.searchParams.get('room'), 'pub-ffa-main');
    const mode = sanitizeMode(url.searchParams.get('mode'));
    const isPublic = url.searchParams.get('public') === '1';
    const maxPlayers = clampMaxPlayers(url.searchParams.get('max'));
    const peerId = String(url.searchParams.get('peerId') || `p_${randomCode(6).toLowerCase()}`).slice(0, 32);
    const name = String(url.searchParams.get('name') || 'Player').trim().slice(0, 24) || 'Player';
    const color = String(url.searchParams.get('color') || '#38bdf8').slice(0, 16);
    let team = String(url.searchParams.get('team') || 'ffa').toLowerCase();

    const existingSockets = this.ctx.getWebSockets();
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    if (existingSockets.length >= maxPlayers) {
      server.accept();
      server.send(JSON.stringify({ type: 'room_full', targetId: peerId, maxPlayers, roomId: room }));
      server.close(1008, 'Room full');
      return new Response(null, { status: 101, webSocket: client });
    }

    const existingPlayers = [];
    let redCount = 0;
    let blueCount = 0;
    for (const sock of existingSockets) {
      const m = sock.deserializeAttachment();
      if (!m || !m.peerId) continue;
      if (m.team === 'red') redCount++;
      if (m.team === 'blue') blueCount++;
      existingPlayers.push({
        id: m.peerId,
        n: m.name,
        tm: m.team,
        c: m.color
      });
    }

    if (mode === 'tdm' && team !== 'red' && team !== 'blue') {
      team = redCount <= blueCount ? 'red' : 'blue';
    } else if (!['ffa', 'red', 'blue', 'green'].includes(team)) {
      team = mode === 'tdm' ? 'red' : 'ffa';
    }

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      peerId,
      name,
      team,
      color,
      room,
      mode,
      isPublic,
      maxPlayers,
      lastStateAt: 0
    });

    server.send(
      JSON.stringify({
        t: 'welcome',
        room,
        mode,
        maxPlayers,
        team,
        players: existingPlayers,
        sharedVars: Array.from(this.sharedVars.entries()),
        placedBlocks: this.placedBlocks.slice(-MAX_PLACED_BLOCKS)
      })
    );

    const joinPayload = JSON.stringify({
      type: 'join',
      peerId,
      name,
      team,
      color
    });
    this._broadcast(joinPayload, server);

    this._syncMatchmaker(room, mode, existingSockets.length + 1, maxPlayers, isPublic);

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > MAX_WS_PAYLOAD_BYTES) return;

    let pkt;
    try {
      pkt = JSON.parse(message);
    } catch (_) {
      return;
    }
    if (!pkt || typeof pkt !== 'object') return;

    // O(1) edge RTT ping echo — never broadcast to room
    if (pkt.t === 'ping' || pkt.type === 'ping' || pkt.type === 'ping_req') {
      try {
        ws.send(JSON.stringify({ t: 'pong', t0: pkt.t0 }));
      } catch (_) {}
      return;
    }

    const meta = ws.deserializeAttachment() || {};
    const now = Date.now();

    // Compact state frame rate-limit to prevent client spam / lag spikes
    if (pkt.t === 's' || pkt.type === 'state') {
      if (now - (meta.lastStateAt || 0) < MIN_STATE_INTERVAL_MS) return;
      meta.lastStateAt = now;
      if (typeof pkt.n === 'string' && pkt.n.trim()) meta.name = pkt.n.trim().slice(0, 24);
      if (typeof pkt.tm === 'string') meta.team = pkt.tm.slice(0, 8);
      if (typeof pkt.c === 'string') meta.color = pkt.c.slice(0, 16);
      ws.serializeAttachment(meta);
      this._broadcast(message, ws);
      return;
    }

    // Deduplicate PvP hits
    if (pkt.type === 'pvp_hit' && pkt.hitId) {
      if (!this._recordHitId(String(pkt.hitId))) return;
    }

    if (pkt.type === 'shared_var' && pkt.key) {
      this.sharedVars.set(String(pkt.key).slice(0, 32), pkt.value);
    } else if (pkt.type === 'world_action' && pkt.actionType === 'placeBlock' && pkt.data) {
      this.placedBlocks.push(pkt.data);
      if (this.placedBlocks.length > MAX_PLACED_BLOCKS) {
        this.placedBlocks.shift();
      }
    }

    this._broadcast(message, ws);
  }

  async webSocketClose(ws) {
    const meta = ws.deserializeAttachment() || {};
    if (meta.peerId) {
      this._broadcast(
        JSON.stringify({
          type: 'leave',
          peerId: meta.peerId,
          name: meta.name || meta.peerId
        }),
        ws
      );
    }

    const remaining = this.ctx.getWebSockets().filter((s) => s !== ws).length;
    this._syncMatchmaker(
      meta.room || 'pub-ffa-main',
      meta.mode || 'ffa',
      remaining,
      meta.maxPlayers || DEFAULT_MAX_PLAYERS,
      Boolean(meta.isPublic)
    );
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}
