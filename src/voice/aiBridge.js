import { GoogleGenAI } from '@google/genai';
import mongoose from 'mongoose';
import { SYSTEM_INSTRUCTION } from '../gemini.js';
import { CallLog } from '../models/CallLog.js';
import { executeToolCall, toolDeclarations } from '../tools.js';

const VOICE_STYLE_SUFFIX =
  ' Reply in under 2 sentences using plain text only, with no markdown, no lists, no emojis, and never read out URLs.';

const VOICE_SYSTEM_INSTRUCTION = `${SYSTEM_INSTRUCTION}${VOICE_STYLE_SUFFIX}`;
const MAX_TOOL_ROUNDS = 5;

const sessions = new Map();
let cachedClient = null;

function getGenAIClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    throw new Error('GEMINI_API_KEY is not configured.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ apiKey });
  }
  return cachedClient;
}

/**
 * Strip markdown, lists, URLs, and emojis so replies sound natural over TTS.
 */
export function sanitizeSpokenText(text = '') {
  return String(text)
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[`*_~#>]/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function initVoiceSession(callId) {
  if (!callId) return null;
  let session = sessions.get(callId);
  if (!session) {
    session = {
      callId,
      startedAt: Date.now(),
      contents: [],
      transcriptLines: [],
      noSpeechCount: 0,
      saved: false,
    };
    sessions.set(callId, session);
  }
  return session;
}

export function recordReceptionistLine(callId, line) {
  const session = initVoiceSession(callId);
  if (session && line) {
    session.transcriptLines.push(`Receptionist: ${line}`);
  }
}

export function incrementNoSpeech(callId) {
  const session = initVoiceSession(callId);
  if (!session) return 1;
  session.noSpeechCount += 1;
  return session.noSpeechCount;
}

export function resetNoSpeech(callId) {
  const session = initVoiceSession(callId);
  if (session) {
    session.noSpeechCount = 0;
  }
}

/**
 * Process one spoken turn using the shared showroom prompt and MongoDB tools.
 */
export async function handleVoiceTurn(callId, userSpeech) {
  const session = initVoiceSession(callId);
  const text = String(userSpeech || '').trim();
  if (!text) {
    throw new Error('Empty user speech provided to handleVoiceTurn.');
  }

  if (session) {
    session.noSpeechCount = 0;
    session.transcriptLines.push(`Caller: ${text}`);
  }

  const contents = session ? [...session.contents] : [];
  contents.push({
    role: 'user',
    parts: [{ text }],
  });

  const model = process.env.GEMINI_TEXT_MODEL || 'gemini-3.5-flash-lite';
  const ai = getGenAIClient();

  let response;
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: VOICE_SYSTEM_INSTRUCTION,
        tools: [{ functionDeclarations: toolDeclarations }],
      },
    });

    const modelContent = response.candidates?.[0]?.content;
    if (modelContent) {
      contents.push(modelContent);
    }

    const functionCalls = response.functionCalls;
    if (!functionCalls || functionCalls.length === 0) {
      break;
    }

    const functionResponseParts = [];
    for (const call of functionCalls) {
      console.log(
        `[VoiceAI] Tool call -> ${call.name}(${JSON.stringify(call.args || {})})`,
      );
      const result = await executeToolCall(call.name, call.args || {});
      console.log(`[VoiceAI] Tool result <- ${call.name}:`, result);

      functionResponseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: { result },
        },
      });
    }

    contents.push({
      role: 'user',
      parts: functionResponseParts,
    });
  }

  const spokenReply =
    sanitizeSpokenText(response?.text || '') ||
    'I could not find that right now. Could you please repeat your question?';

  if (session) {
    session.contents = contents;
    session.transcriptLines.push(`Receptionist: ${spokenReply}`);
  }

  return spokenReply;
}

/**
 * Persist transcript to CallLog in the same shape as the browser flow and clear session state.
 */
export async function endVoiceSession(callId, reportedDurationSeconds, { clear = true } = {}) {
  if (!callId) return;
  const session = sessions.get(callId);
  if (clear) {
    sessions.delete(callId);
  }

  if (!session || session.transcriptLines.length === 0) {
    return;
  }

  if (mongoose.connection.readyState !== 1) {
    return;
  }

  const parsedDuration = Number(reportedDurationSeconds);
  const duration =
    Number.isFinite(parsedDuration) && parsedDuration > 0
      ? Math.round(parsedDuration)
      : Math.max(1, Math.round((Date.now() - session.startedAt) / 1000));

  const transcript = session.transcriptLines.join('\n');
  const summary = `Voice call (${duration}s, ${session.transcriptLines.length} transcript turns)`;

  try {
    await CallLog.updateOne(
      { callId },
      {
        $set: {
          callId,
          duration,
          transcript,
          summary,
        },
      },
      { upsert: true },
    );
    session.saved = true;
  } catch (err) {
    console.warn('[VoiceAI] Failed to save CallLog:', err.message);
  }
}

export function getActiveVoiceSessionCount() {
  return sessions.size;
}
