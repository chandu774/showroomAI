import 'dotenv/config';
import cors from 'cors';
import { randomUUID } from 'crypto';
import dns from 'node:dns';
import express from 'express';
import http from 'http';
import mongoose from 'mongoose';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { createGeminiLiveSession } from './gemini.js';
import { CallLog } from './models/CallLog.js';
import apiRouter from './routes/api.js';
import voiceRouter from './routes/voice.js';
import { handleTwilioMediaStream } from './voice/mediaStream.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MONGODB_URI =
  process.env.MONGODB_URI || 'mongodb://localhost:27017/showroom-ai';
const PUBLIC_DIR = path.resolve(__dirname, '../public');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(PUBLIC_DIR));
app.use('/api', apiRouter);
app.use('/voice', voiceRouter);

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    mongoState: mongoose.connection.readyState,
  });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

function sendJson(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

async function persistCallLog({ callId, startedAt, transcriptLines }) {
  if (mongoose.connection.readyState !== 1 || transcriptLines.length === 0) {
    return;
  }

  const durationSeconds = Math.max(
    1,
    Math.round((Date.now() - startedAt) / 1000),
  );
  const transcript = transcriptLines.join('\n');
  const summary = `Voice call (${durationSeconds}s, ${transcriptLines.length} transcript turns)`;

  try {
    await CallLog.create({
      callId,
      direction: 'browser',
      status: 'completed',
      duration: durationSeconds,
      transcript,
      summary,
    });
  } catch (err) {
    console.warn('[Server] Failed to save CallLog:', err.message);
  }
}

wss.on('connection', (ws, req) => {
  if (req?.url?.startsWith('/voice/stream')) {
    handleTwilioMediaStream(ws);
    return;
  }

  console.log('[Server] Browser client connected');

  const callId = randomUUID();
  const startedAt = Date.now();
  const transcriptLines = [];

  let geminiSession = null;
  let clientClosed = false;
  let callSaved = false;
  const pendingAudioChunks = [];

  const finalizeCallLog = () => {
    if (callSaved) return;
    callSaved = true;
    void persistCallLog({ callId, startedAt, transcriptLines });
  };

  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      const pcmBuffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
      if (geminiSession) {
        geminiSession.sendAudio(pcmBuffer);
      } else if (pendingAudioChunks.length < 50) {
        pendingAudioChunks.push(pcmBuffer);
      }
      return;
    }

    try {
      const msg = JSON.parse(data.toString());
      if (msg.type === 'end_audio' && geminiSession) {
        geminiSession.endAudioStream();
      }
    } catch {
      // Ignore malformed non-binary control messages.
    }
  });

  ws.on('close', () => {
    console.log('[Server] Browser client disconnected');
    clientClosed = true;
    pendingAudioChunks.length = 0;
    geminiSession?.close();
    geminiSession = null;
    finalizeCallLog();
  });

  ws.on('error', (err) => {
    console.error('[Server] Browser WebSocket error:', err.message);
  });

  createGeminiLiveSession({
    onAudio: (audioBuffer) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(audioBuffer, { binary: true });
      }
    },
    onInterrupt: () => {
      sendJson(ws, { type: 'interrupted' });
    },
    onTranscript: (event) => {
      if (event?.text) {
        const prefix = event.speaker === 'user' ? 'Caller' : 'Receptionist';
        transcriptLines.push(`${prefix}: ${event.text}`);
      }
      sendJson(ws, { type: 'transcript', ...event });
    },
    onError: (err) => {
      sendJson(ws, { type: 'error', message: err.message });
    },
    onClose: (reason) => {
      finalizeCallLog();
      if (ws.readyState === WebSocket.OPEN) {
        sendJson(ws, { type: 'status', status: 'closed', reason });
        ws.close();
      }
    },
  })
    .then((session) => {
      if (clientClosed) {
        session.close();
        return;
      }

      geminiSession = session;
      while (pendingAudioChunks.length > 0) {
        geminiSession.sendAudio(pendingAudioChunks.shift());
      }
      sendJson(ws, { type: 'ready' });
    })
    .catch((err) => {
      console.error('[Server] Failed to start Gemini Live session:', err.message);
      sendJson(ws, { type: 'error', message: err.message });
      if (ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
    });
});

async function startServer() {
  try {
    if (
      MONGODB_URI.startsWith('mongodb+srv://') &&
      dns.getServers().every((ip) => ip === '127.0.0.1' || ip === '::1')
    ) {
      dns.setServers(['8.8.8.8', '1.1.1.1']);
    }

    await mongoose.connect(MONGODB_URI, {
      serverSelectionTimeoutMS: 5000,
    });
    console.log(
      `[MongoDB] Connected to host "${mongoose.connection.host}" (db: "${mongoose.connection.name}")`,
    );
  } catch (err) {
    console.error('[MongoDB] Connection failed:', err.message);
  }

  server.listen(PORT, () => {
    console.log(`[Server] Showroom AI running at http://localhost:${PORT}`);
  });
}

void startServer();
