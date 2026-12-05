import { GoogleGenAI, Modality } from '@google/genai';
import { executeToolCall, toolDeclarations } from './tools.js';

// Note: models/gemini-2.0-flash-exp was shut down on June 1, 2026.
// Defaulting to the current Live API model (gemini-3.8-live), overridable via GEMINI_LIVE_MODEL.
const DEFAULT_LIVE_MODEL = process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live';

export const SYSTEM_INSTRUCTION =
  'You are a professional Rolls-Royce car showroom receptionist answering phone calls. You MUST call the provided database tools (listVehicles, getVehiclePrice, searchVehiclesByBudget) before answering any question about vehicles, variants, fuel types, availability, or prices. Respond ONLY using the exact data returned by these tools—never invent prices, never guess specs, and never mention cars not present in the database tool results. If a requested model or variant is not in the tool results, state clearly that it is not in our current showroom inventory. When a caller wants a callback, quote, or private viewing, ask for their name and phone number and call saveLead to record their inquiry.';

/**
 * Manages a single bidirectional audio + tool-calling session with Gemini Live.
 */
export class GeminiLiveSession {
  /**
   * @param {object} options
   * @param {string} [options.apiKey]
   * @param {string} [options.model]
   * @param {(audioBuffer: Buffer) => void} options.onAudio
   * @param {() => void} [options.onInterrupt]
   * @param {(event: { speaker: 'user' | 'model', text: string }) => void} [options.onTranscript]
   * @param {(error: Error) => void} [options.onError]
   * @param {(reason?: string) => void} [options.onClose]
   */
  constructor({
    apiKey = process.env.GEMINI_API_KEY,
    model = DEFAULT_LIVE_MODEL,
    onAudio,
    onInterrupt,
    onTranscript,
    onError,
    onClose,
  } = {}) {
    if (!apiKey || apiKey === 'your_gemini_api_key_here') {
      throw new Error(
        'GEMINI_API_KEY is not configured. Set a valid key in your .env file.',
      );
    }

    this.ai = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: 'v1beta' },
    });
    this.model = model;
    this.onAudio = onAudio;
    this.onInterrupt = onInterrupt;
    this.onTranscript = onTranscript;
    this.onError = onError;
    this.onClose = onClose;
    this.session = null;
    this.isClosed = false;
  }

  /**
   * Open the BidiGenerateContent WebSocket session with Gemini Live.
   */
  async connect() {
    this.session = await this.ai.live.connect({
      model: this.model,
      config: {
        responseModalities: [Modality.AUDIO],
        systemInstruction: {
          parts: [{ text: SYSTEM_INSTRUCTION }],
        },
        tools: [{ functionDeclarations: toolDeclarations }],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
      },
      callbacks: {
        onopen: () => {
          console.log(`[GeminiLive] Connected using model "${this.model}"`);
        },
        onmessage: (message) => {
          void this.#handleServerMessage(message);
        },
        onerror: (event) => {
          const err =
            event instanceof Error
              ? event
              : new Error(event?.message || 'Gemini Live WebSocket error');
          console.error('[GeminiLive] Error:', err.message);
          this.onError?.(err);
        },
        onclose: (event) => {
          this.isClosed = true;
          const reason = event?.reason || 'Session closed';
          console.log(`[GeminiLive] Closed: ${reason}`);
          this.onClose?.(reason);
        },
      },
    });

    return this;
  }

  /**
   * Stream raw 16kHz 16-bit little-endian mono PCM audio bytes to Gemini.
   * @param {Buffer | Uint8Array} pcmChunk
   */
  sendAudio(pcmChunk) {
    if (!this.session || this.isClosed || !pcmChunk || pcmChunk.length === 0) {
      return;
    }

    const buffer = Buffer.isBuffer(pcmChunk)
      ? pcmChunk
      : Buffer.from(pcmChunk);

    this.session.sendRealtimeInput({
      audio: {
        data: buffer.toString('base64'),
        mimeType: 'audio/pcm;rate=16000',
      },
    });
  }

  /**
   * Signal end of an audio segment (Hybrid VAD hint when mic stops).
   */
  endAudioStream() {
    if (!this.session || this.isClosed) {
      return;
    }
    this.session.sendRealtimeInput({ audioStreamEnd: true });
  }

  /**
   * Close the Gemini Live session cleanly.
   */
  close() {
    if (this.isClosed) {
      return;
    }
    this.isClosed = true;
    try {
      this.session?.close();
    } catch (err) {
      console.warn('[GeminiLive] Error while closing session:', err.message);
    }
    this.session = null;
  }

  async #handleServerMessage(message) {
    try {
      const content = message.serverContent;
      if (content) {
        if (content.interrupted) {
          this.onInterrupt?.();
        }

        if (content.modelTurn?.parts) {
          for (const part of content.modelTurn.parts) {
            if (part.inlineData?.data) {
              const audioBuffer = Buffer.from(part.inlineData.data, 'base64');
              this.onAudio?.(audioBuffer);
            }
          }
        }

        if (content.inputTranscription?.text) {
          this.onTranscript?.({
            speaker: 'user',
            text: content.inputTranscription.text,
          });
        }

        if (content.outputTranscription?.text) {
          this.onTranscript?.({
            speaker: 'model',
            text: content.outputTranscription.text,
          });
        }
      }

      if (message.toolCall?.functionCalls?.length) {
        await this.#handleToolCalls(message.toolCall.functionCalls);
      }
    } catch (err) {
      console.error('[GeminiLive] Failed to handle server message:', err);
      this.onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async #handleToolCalls(functionCalls) {
    if (!this.session || this.isClosed) {
      return;
    }

    const functionResponses = [];

    for (const call of functionCalls) {
      console.log(
        `[GeminiLive] Tool call -> ${call.name}(${JSON.stringify(call.args || {})})`,
      );
      const result = await executeToolCall(call.name, call.args || {});
      console.log(`[GeminiLive] Tool result <- ${call.name}:`, result);

      functionResponses.push({
        id: call.id,
        name: call.name,
        response: { result },
      });
    }

    if (!this.isClosed && this.session) {
      this.session.sendToolResponse({ functionResponses });
    }
  }
}

/**
 * Convenience factory to create and connect a Gemini Live session.
 */
export async function createGeminiLiveSession(options) {
  const client = new GeminiLiveSession(options);
  return client.connect();
}
