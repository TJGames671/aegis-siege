import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  archivePath: string;
  data: Buffer;
  mode: number;
}

function collectFiles(absRoot: string, relPrefix: string, skipDirs: Set<string>, out: ZipEntry[]) {
  if (!fs.existsSync(absRoot)) return;
  const stat = fs.statSync(absRoot);
  if (stat.isFile()) {
    out.push({
      archivePath: relPrefix.replace(/\\/g, '/'),
      data: fs.readFileSync(absRoot),
      mode: stat.mode & 0o777,
    });
    return;
  }
  if (!stat.isDirectory()) return;

  const entries = fs.readdirSync(absRoot, { withFileTypes: true });
  for (const entry of entries) {
    const childAbs = path.join(absRoot, entry.name);
    const childRel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name) || skipDirs.has(childRel.replace(/\\/g, '/'))) continue;
      collectFiles(childAbs, childRel, skipDirs, out);
    } else if (entry.isFile()) {
      const fStat = fs.statSync(childAbs);
      out.push({
        archivePath: childRel.replace(/\\/g, '/'),
        data: fs.readFileSync(childAbs),
        mode: fStat.mode & 0o777,
      });
    }
  }
}

function buildZipBuffer(entries: ZipEntry[]): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.archivePath, 'utf8');
    const compressed = zlib.deflateRawSync(entry.data);
    const useDeflate = compressed.length < entry.data.length;
    const payload = useDeflate ? compressed : entry.data;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(entry.data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localChunks.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE((3 << 8) | 20, 4); // Unix creator
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(entry.data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    // Preserve Unix file permissions (including +x on gradlew)
    const unixMode = (0o100000 | (entry.mode || 0o644)) >>> 0;
    centralHeader.writeUInt32LE((unixMode << 16) >>> 0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

interface ClientMeta {
  ws: WebSocket;
  uid: string;
  displayName: string;
  defenses: unknown[];
  unitLevels: Record<string, number>;
  roomCode: string | null;
}

interface QueuedPlayer {
  uid: string;
  displayName: string;
  defenses: unknown[];
  unitLevels: Record<string, number>;
  ws: WebSocket;
}

interface RoomMember {
  uid: string;
  displayName: string;
  side: 'attacker' | 'defender';
  defenses: unknown[];
  unitLevels: Record<string, number>;
  ws: WebSocket;
}

interface ActiveRoom {
  code: string;
  attackerUid: string;
  defenderUid: string;
  clients: Set<WebSocket>;
  members: Map<string, RoomMember>;
}

const MAX_LOBBY_PLAYERS = 8;
const PORT = Number(process.env.PORT || 3000);
const clients = new Map<WebSocket, ClientMeta>();
const pvpQueue: QueuedPlayer[] = [];
const rooms = new Map<string, ActiveRoom>();

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function removeFromQueue(ws: WebSocket) {
  const idx = pvpQueue.findIndex((q) => q.ws === ws);
  if (idx !== -1) {
    pvpQueue.splice(idx, 1);
  }
}

function broadcastRoom(code: string, payload: Record<string, unknown>, excludeWs?: WebSocket) {
  const room = rooms.get(code);
  if (!room) return;
  for (const client of room.clients) {
    if (client !== excludeWs && client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(payload));
    }
  }
}

function broadcastLobbyState(code: string) {
  const room = rooms.get(code);
  if (!room) return;
  const members = Array.from(room.members.values()).map((m) => ({
    uid: m.uid,
    displayName: m.displayName,
    side: m.side,
  }));
  broadcastRoom(code, {
    type: 'lobby:state',
    roomCode: code,
    members,
    count: members.length,
    maxPlayers: MAX_LOBBY_PLAYERS,
  });
  broadcastRoom(code, {
    type: 'lobby:presence',
    roomCode: code,
    count: members.length,
  });
}

function removeClientFromRoom(roomCode: string, ws: WebSocket, meta: ClientMeta, notifyBattleLeave: boolean) {
  const room = rooms.get(roomCode);
  if (!room) return;
  room.clients.delete(ws);
  const memberKey = meta.uid || '';
  if (memberKey) {
    const existing = room.members.get(memberKey);
    if (existing && existing.ws === ws) {
      room.members.delete(memberKey);
    }
  }
  if (notifyBattleLeave) {
    broadcastRoom(roomCode, { type: 'battle:opponent_left', uid: meta.uid }, ws);
  }
  broadcastLobbyState(roomCode);
  if (room.clients.size === 0 && room.members.size === 0) {
    rooms.delete(roomCode);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, queued: pvpQueue.length, rooms: rooms.size });
  });

  app.get('/api/download-android-project', (_req, res) => {
    try {
      const rootDir = __dirname;
      const skipDirs = new Set([
        'node_modules',
        '.git',
        'dist',
        'android/.gradle',
        'android/build',
        'android/app/build',
        '.idea',
      ]);
      const targets = [
        'android',
        'src',
        '.github/workflows/build-android-apk.yml',
        'capacitor.config.ts',
        'ANDROID_BUILD_GUIDE.md',
        'package.json',
        'package-lock.json',
        'tsconfig.json',
        'vite.config.ts',
        'index.html',
        'firebase-applet-config.json',
      ];
      const entries: ZipEntry[] = [];
      for (const target of targets) {
        const abs = path.join(rootDir, target);
        collectFiles(abs, target, skipDirs, entries);
      }
      if (entries.length === 0) {
        res.status(404).json({ error: 'Android project files not found' });
        return;
      }
      const zipBuf = buildZipBuffer(entries);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="aegis-siege-android.zip"');
      res.setHeader('Content-Length', String(zipBuf.length));
      res.send(zipBuf);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to package Android project',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    clients.set(ws, {
      ws,
      uid: '',
      displayName: 'Commander',
      defenses: [],
      unitLevels: {},
      roomCode: null,
    });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const meta = clients.get(ws);
      if (!meta) return;

      const type = String(msg.type || '');

      if (type === 'auth:hello') {
        meta.uid = String(msg.uid || '');
        meta.displayName = String(msg.displayName || 'Commander').slice(0, 64);
        meta.defenses = Array.isArray(msg.defenses) ? msg.defenses : [];
        meta.unitLevels =
          msg.unitLevels && typeof msg.unitLevels === 'object'
            ? (msg.unitLevels as Record<string, number>)
            : {};
        sendJson(ws, { type: 'auth:ack', uid: meta.uid });
        return;
      }

      if (type === 'pvp:queue') {
        if (msg.uid) meta.uid = String(msg.uid);
        if (msg.displayName) meta.displayName = String(msg.displayName).slice(0, 64);
        if (!meta.uid) return;
        removeFromQueue(ws);
        meta.defenses = Array.isArray(msg.defenses) ? msg.defenses : meta.defenses;
        meta.unitLevels =
          msg.unitLevels && typeof msg.unitLevels === 'object'
            ? (msg.unitLevels as Record<string, number>)
            : meta.unitLevels;

        // Find another commander in queue
        const opponentIdx = pvpQueue.findIndex((q) => q.uid !== meta.uid);
        if (opponentIdx !== -1) {
          const opponent = pvpQueue.splice(opponentIdx, 1)[0];
          const roomCode = `PVP_${Date.now().toString(36).toUpperCase()}`;
          const seed = Math.floor(Math.random() * 900000) + 100000;

          const room: ActiveRoom = {
            code: roomCode,
            attackerUid: meta.uid,
            defenderUid: opponent.uid,
            clients: new Set([ws, opponent.ws]),
            members: new Map([
              [
                meta.uid,
                {
                  uid: meta.uid,
                  displayName: meta.displayName,
                  side: 'attacker',
                  defenses: meta.defenses,
                  unitLevels: meta.unitLevels,
                  ws,
                },
              ],
              [
                opponent.uid,
                {
                  uid: opponent.uid,
                  displayName: opponent.displayName,
                  side: 'defender',
                  defenses: opponent.defenses,
                  unitLevels: opponent.unitLevels,
                  ws: opponent.ws,
                },
              ],
            ]),
          };
          rooms.set(roomCode, room);
          meta.roomCode = roomCode;
          const oppMeta = clients.get(opponent.ws);
          if (oppMeta) oppMeta.roomCode = roomCode;

          sendJson(ws, {
            type: 'pvp:matched',
            roomCode,
            playerRole: 'attacker',
            opponentUid: opponent.uid,
            opponentName: opponent.displayName,
            isMutualAttack: true,
            attackerLayout: meta.defenses,
            defenderLayout: opponent.defenses,
            attackerUnitLevels: meta.unitLevels,
            defenderUnitLevels: opponent.unitLevels,
            replaySeed: seed,
          });

          sendJson(opponent.ws, {
            type: 'pvp:matched',
            roomCode,
            playerRole: 'defender',
            opponentUid: meta.uid,
            opponentName: meta.displayName,
            isMutualAttack: true,
            attackerLayout: meta.defenses,
            defenderLayout: opponent.defenses,
            attackerUnitLevels: meta.unitLevels,
            defenderUnitLevels: opponent.unitLevels,
            replaySeed: seed,
          });
        } else {
          pvpQueue.push({
            uid: meta.uid,
            displayName: meta.displayName,
            defenses: meta.defenses,
            unitLevels: meta.unitLevels,
            ws,
          });
          sendJson(ws, { type: 'pvp:queued', position: pvpQueue.length });
        }
        return;
      }

      if (type === 'pvp:cancel') {
        removeFromQueue(ws);
        return;
      }

      if (type === 'lobby:join') {
        const roomCode = String(msg.roomCode || '').trim().toUpperCase();
        if (!roomCode) return;

        if (msg.uid) meta.uid = String(msg.uid);
        if (msg.displayName) meta.displayName = String(msg.displayName).slice(0, 64);
        meta.defenses = Array.isArray(msg.defenses) ? msg.defenses : meta.defenses;
        meta.unitLevels =
          msg.unitLevels && typeof msg.unitLevels === 'object'
            ? (msg.unitLevels as Record<string, number>)
            : meta.unitLevels;

        if (meta.roomCode && meta.roomCode !== roomCode) {
          removeClientFromRoom(meta.roomCode, ws, meta, false);
        }

        let room = rooms.get(roomCode);
        if (!room) {
          room = {
            code: roomCode,
            attackerUid: '',
            defenderUid: '',
            clients: new Set(),
            members: new Map(),
          };
          rooms.set(roomCode, room);
        }

        const memberKey = meta.uid || `anon_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const existingMember = room.members.get(memberKey);

        if (!existingMember && room.members.size >= MAX_LOBBY_PLAYERS) {
          sendJson(ws, {
            type: 'lobby:error',
            message: `Lobby ${roomCode} is full (max ${MAX_LOBBY_PLAYERS} commanders).`,
          });
          return;
        }

        if (existingMember && existingMember.ws !== ws) {
          room.clients.delete(existingMember.ws);
        }

        let side: 'attacker' | 'defender';
        if (msg.preferredSide === 'attacker' || msg.preferredSide === 'defender') {
          side = msg.preferredSide;
        } else if (existingMember) {
          side = existingMember.side;
        } else {
          let blueCount = 0;
          let redCount = 0;
          for (const m of room.members.values()) {
            if (m.side === 'attacker') blueCount++;
            else redCount++;
          }
          side = blueCount <= redCount ? 'attacker' : 'defender';
        }

        meta.roomCode = roomCode;
        room.clients.add(ws);
        room.members.set(memberKey, {
          uid: memberKey,
          displayName: meta.displayName,
          side,
          defenses: meta.defenses,
          unitLevels: meta.unitLevels,
          ws,
        });

        broadcastLobbyState(roomCode);
        return;
      }

      if (type === 'lobby:team') {
        const roomCode = String(msg.roomCode || meta.roomCode || '').trim().toUpperCase();
        const room = rooms.get(roomCode);
        if (!room) return;
        const targetUid = String(msg.uid || meta.uid || '');
        const member = room.members.get(targetUid);
        if (!member) return;
        member.side = msg.side === 'defender' ? 'defender' : 'attacker';
        broadcastLobbyState(roomCode);
        return;
      }

      if (type === 'lobby:invite') {
        const roomCode = String(msg.roomCode || meta.roomCode || '').trim().toUpperCase();
        const toUid = String(msg.toUid || '');
        if (!roomCode || !toUid) return;
        let delivered = 0;
        for (const [targetWs, targetMeta] of clients.entries()) {
          if (targetMeta.uid === toUid && targetWs.readyState === WebSocket.OPEN) {
            sendJson(targetWs, {
              type: 'lobby:invited',
              roomCode,
              hostUid: meta.uid,
              hostName: meta.displayName || String(msg.fromName || 'Commander'),
            });
            delivered++;
          }
        }
        sendJson(ws, {
          type: 'lobby:invite_ack',
          roomCode,
          toUid,
          delivered: delivered > 0,
        });
        return;
      }

      if (type === 'lobby:leave') {
        const roomCode = String(msg.roomCode || meta.roomCode || '').trim().toUpperCase();
        if (roomCode) {
          removeClientFromRoom(roomCode, ws, meta, false);
        }
        meta.roomCode = null;
        return;
      }

      if (type === 'lobby:start') {
        const roomCode = String(msg.roomCode || meta.roomCode || '').trim().toUpperCase();
        const room = rooms.get(roomCode);
        if (!room) return;

        const seed = Math.floor(Math.random() * 900000) + 100000;
        const members = Array.from(room.members.values());

        // Ensure host's latest preferred role is respected if passed and only 2 members or host changed
        const blueMembers = members.filter((m) => m.side === 'attacker');
        const redMembers = members.filter((m) => m.side === 'defender');

        if (blueMembers.length === 0 || redMembers.length === 0) {
          sendJson(ws, {
            type: 'lobby:error',
            message: 'Both Blue Team and Red Team need at least 1 commander to start.',
          });
          return;
        }

        const leadBlue = blueMembers[0];
        const leadRed = redMembers[0];

        for (const member of members) {
          const opponents = member.side === 'attacker' ? redMembers : blueMembers;
          const opponentName = opponents.map((o) => o.displayName).join(', ') || 'Opponent';
          const opponentUid = opponents[0]?.uid || 'friend';

          sendJson(member.ws, {
            type: 'lobby:started',
            roomCode,
            playerRole: member.side,
            opponentUid,
            opponentName,
            isMutualAttack: true,
            attackerLayout: leadBlue.defenses,
            defenderLayout: leadRed.defenses,
            attackerUnitLevels: leadBlue.unitLevels,
            defenderUnitLevels: leadRed.unitLevels,
            replaySeed: seed,
          });
        }
        return;
      }

      if (type === 'battle:spawn') {
        const roomCode = String(msg.roomCode || meta.roomCode || '').trim().toUpperCase();
        broadcastRoom(
          roomCode,
          {
            type: 'battle:spawn',
            senderUid: String(msg.senderUid || meta.uid || ''),
            side: msg.side,
            unitId: msg.unitId,
            lane: msg.lane,
            level: msg.level,
            t: msg.t,
          },
          ws
        );
        return;
      }

      if (type === 'battle:order') {
        const roomCode = String(msg.roomCode || meta.roomCode || '').trim().toUpperCase();
        broadcastRoom(
          roomCode,
          {
            type: 'battle:order',
            senderUid: String(msg.senderUid || meta.uid || ''),
            side: msg.side,
            order: msg.order,
            t: msg.t,
          },
          ws
        );
        return;
      }

      if (type === 'battle:ability') {
        const roomCode = String(msg.roomCode || meta.roomCode || '').trim().toUpperCase();
        broadcastRoom(
          roomCode,
          {
            type: 'battle:ability',
            senderUid: String(msg.senderUid || meta.uid || ''),
            side: msg.side,
            unitId: msg.unitId,
            t: msg.t,
          },
          ws
        );
        return;
      }

      if (type === 'battle:leave') {
        const roomCode = String(msg.roomCode || meta.roomCode || '').trim().toUpperCase();
        if (roomCode) {
          removeClientFromRoom(roomCode, ws, meta, true);
        }
        meta.roomCode = null;
      }
    });

    ws.on('close', () => {
      removeFromQueue(ws);
      const meta = clients.get(ws);
      if (meta?.roomCode) {
        removeClientFromRoom(meta.roomCode, ws, meta, true);
      }
      clients.delete(ws);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Aegis Siege server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
