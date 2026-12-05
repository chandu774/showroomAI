import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { WebSocket } from 'ws';
import { createGeminiLiveSession } from '../gemini.js';
import { CallLog } from '../models/CallLog.js';
import {
  mulaw8kToPcm16k,
  Pcm24kToMulaw8kConverter,
} from './audioCodec.js';

// Active media streams keyed by streamSid and callSid to prevent duplicate sessions
const activeByStreamSid = new Map();
const activeByCallSid = new Map();
const callTranscripts = new Map();

function getStreamSecret() {
  return process.env.TWILIO_AUTH_TOKEN || process.env.GEMINI_API_KEY || '';
}

/**
 * Create a short-lived HMAC token bound to a CallSid for authenticating /voice/stream.
 */
export function createStreamToken(callSid) {
  const secret = getStreamSecret();
  if (!callSid || !secret) return '';
  return crypto
    .createHmac('sha256', secret)
    .update(String(callSid))
    .digest('hex');
}

export function verifyStreamToken(callSid, token) {
  if (!callSid || !token) return false;
  const expected = createStreamToken(callSid);
  if (!expected || expected.length !== token.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(token));
}

/**
 * Persist or update CallLog for a Twilio Media Stream call in the exact same shape as browser calls.
 */
export async function finalizeMediaStreamCallLog(
  callSid,
  reportedDurationSeconds,
  { clear = true } = {},
) {
  if (!callSid) return;
  const state = callTranscripts.get(callSid);
  if (clear) {
    callTranscripts.delete(callSid);
  }

  if (!state || state.transcriptLines.length === 0) {
    return;
  }

  if (mongoose.connection.readyState !== 1) {
    return;
  }

  const parsedDuration = Number(reportedDurationSeconds);
  const duration =
    Number.isFinite(parsedDuration) && parsedDuration > 0
      ? Math.round(parsedDuration)
      : Math.max(1, Math.round((Date.now() - state.startedAt) / 1000));

  const transcript = state.transcriptLines.join('\n');
  const summary = `Voice call (${duration}s, ${state.transcriptLines.length} transcript turns)`;

  try {
    await CallLog.updateOne(
      { callId: callSid },
      {
        $set: {
          callId: callSid,
          duration,
          transcript,
          summary,
        },
      },
      { upsert: true },
    );
  } catch (err) {
    console.warn('[MediaStream] Failed to save CallLog:', err.message);
  }
}

/**
 * Bridge a Twilio Media Streams WebSocket connection to Gemini Live API.
 */
export function handleTwilioMediaStream(ws) {
  console.log('[MediaStream] Twilio WebSocket connected');

  let streamSid = null;
  let callSid = null;
  let geminiSession = null;
  let geminiConnecting = false;
  let closed = false;
  const pendingInboundAudio = [];
  const outboundConverter = new Pcm24kToMulaw8kConverter();

  const cleanup = ({ savePartial = true } = {}) => {
    if (closed) return;
    closed = true;
    pendingInboundAudio.length = 0;
    outboundConverter.reset();

    if (streamSid && activeByStreamSid.get(streamSid) === cleanup) {
      activeByStreamSid.delete(streamSid);
    }
    if (callSid && activeByCallSid.get(callSid) === cleanup) {
      activeByCallSid.delete(callSid);
    }

    if (geminiSession) {
      geminiSession.close();
      geminiSession = null;
    }

    if (savePartial && callSid) {
      void finalizeMediaStreamCallLog(callSid, undefined, { clear: false });
    }
  };

  const sendToTwilio = (payload) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  const startGeminiBridge = async (startPayload) => {
    if (geminiSession || geminiConnecting || closed) {
      return;
    }

    streamSid = startPayload.streamSid;
    callSid =
      startPayload.callSid ||
      startPayload.customParameters?.callSid ||
      streamSid;
    const token = startPayload.customParameters?.streamToken || '';
    const direction = startPayload.customParameters?.direction || 'inbound';

    if (
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_AUTH_TOKEN !== 'your_twilio_auth_token_here' &&
      !verifyStreamToken(callSid, token)
    ) {
      console.warn(`[MediaStream] Unauthorized stream token for ${callSid}`);
      ws.close(1008, 'Invalid stream token');
      cleanup({ savePartial: false });
      return;
    }

    // Prevent duplicate active sessions for the same streamSid or callSid
    if (activeByStreamSid.has(streamSid) || activeByCallSid.has(callSid)) {
      console.warn(
        `[MediaStream] Duplicate stream detected for call=${callSid}; closing duplicate.`,
      );
      ws.close(1008, 'Duplicate stream');
      cleanup({ savePartial: false });
      return;
    }

    activeByStreamSid.set(streamSid, cleanup);
    activeByCallSid.set(callSid, cleanup);

    if (!callTranscripts.has(callSid)) {
      callTranscripts.set(callSid, {
        startedAt: Date.now(),
        transcriptLines: [],
      });
    }

    geminiConnecting = true;
    console.log(
      `[MediaStream] Starting Gemini Live session (callSid=${callSid}, streamSid=${streamSid})`,
    );

    try {
      const session = await createGeminiLiveSession({
        onAudio: (pcm24kBuffer) => {
          if (closed || !streamSid || ws.readyState !== WebSocket.OPEN) return;
          const mulaw = outboundConverter.push(pcm24kBuffer);
          if (mulaw.length > 0) {
            sendToTwilio({
              event: 'media',
              streamSid,
              media: {
                payload: mulaw.toString('base64'),
              },
            });
          }
        },
        onInterrupt: () => {
          outboundConverter.reset();
          if (streamSid) {
            sendToTwilio({ event: 'clear', streamSid });
          }
        },
        onTranscript: (event) => {
          if (!event?.text || !callSid) return;
          const entry = callTranscripts.get(callSid);
          if (entry) {
            const prefix = event.speaker === 'user' ? 'Caller' : 'Receptionist';
            entry.transcriptLines.push(`${prefix}: ${event.text}`);
          }
        },
        onError: (err) => {
          console.error('[MediaStream] Gemini error:', err.message);
        },
        onClose: () => {
          if (!closed) {
            cleanup({ savePartial: true });
            if (ws.readyState === WebSocket.OPEN) {
              ws.close();
            }
          }
        },
      });

      if (closed) {
        session.close();
        return;
      }

      geminiSession = session;
      geminiConnecting = false;

      // Flush any caller audio buffered during setup
      while (pendingInboundAudio.length > 0) {
        geminiSession.sendAudio(pendingInboundAudio.shift());
      }

      // Trigger a natural opening greeting from Gemini Live as the call connects
      try {
        const openingPrompt =
          direction === 'outgoing'
            ? 'You just called a customer from the showroom and they answered the phone. Greet them warmly in one short sentence as the showroom receptionist and ask how you can help them today.'
            : 'A caller just connected on the phone. Greet them warmly in one short sentence as the showroom receptionist and ask how you can help.';
        geminiSession.session?.sendRealtimeInput({
          text: openingPrompt,
        });
      } catch (err) {
        console.warn('[MediaStream] Initial greeting trigger failed:', err.message);
      }
    } catch (err) {
      geminiConnecting = false;
      console.error('[MediaStream] Failed to connect Gemini Live:', err.message);
      cleanup({ savePartial: false });
      if (ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
    }
  };

  ws.on('message', (raw) => {
    if (closed) return;

    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    switch (msg.event) {
      case 'connected':
        console.log('[MediaStream] Twilio connected event received');
        break;
      case 'start':
        if (msg.start) {
          void startGeminiBridge(msg.start);
        }
        break;
      case 'media': {
        const track = msg.media?.track;
        if (track && track !== 'inbound') break;
        const payload = msg.media?.payload;
        if (!payload) break;

        const mulawBuffer = Buffer.from(payload, 'base64');
        const pcm16k = mulaw8kToPcm16k(mulawBuffer);
        if (geminiSession) {
          geminiSession.sendAudio(pcm16k);
        } else if (pendingInboundAudio.length < 50) {
          pendingInboundAudio.push(pcm16k);
        }
        break;
      }
      case 'stop':
        console.log(`[MediaStream] Twilio stop event (callSid=${callSid})`);
        cleanup({ savePartial: true });
        if (ws.readyState === WebSocket.OPEN) {
          ws.close();
        }
        break;
      default:
        break;
    }
  });

  ws.on('close', () => {
    console.log(`[MediaStream] Twilio WebSocket closed (callSid=${callSid})`);
    cleanup({ savePartial: true });
  });

  ws.on('error', (err) => {
    console.error('[MediaStream] Twilio WebSocket error:', err.message);
    cleanup({ savePartial: true });
  });
}

export function getActiveMediaStreamCount() {
  return activeByStreamSid.size;
}
