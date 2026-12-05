/**
 * Pure-JavaScript G.711 mu-law (8 kHz) <-> Linear PCM (16 kHz / 24 kHz) converter
 * for bridging Twilio Media Streams and Gemini Live API.
 */

const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;

// Precompute 256-entry mu-law -> 16-bit PCM decode table
const MULAW_TO_PCM_TABLE = new Int16Array(256);
for (let i = 0; i < 256; i++) {
  const u = ~i & 0xff;
  const sign = u & 0x80;
  const exponent = (u >> 4) & 0x07;
  const mantissa = u & 0x0f;
  let sample = ((mantissa << 3) + MULAW_BIAS) << exponent;
  sample -= MULAW_BIAS;
  MULAW_TO_PCM_TABLE[i] = sign ? -sample : sample;
}

// Precompute 65536-entry 16-bit PCM -> mu-law encode table
const PCM_TO_MULAW_TABLE = new Uint8Array(65536);
for (let i = -32768; i <= 32767; i++) {
  let sample = i;
  let sign = 0;
  if (sample < 0) {
    sign = 0x80;
    sample = -sample;
  }
  if (sample > MULAW_CLIP) {
    sample = MULAW_CLIP;
  }
  sample += MULAW_BIAS;
  let exponent = 7;
  for (
    let expMask = 0x4000;
    (sample & expMask) === 0 && exponent > 0;
    exponent--
  ) {
    expMask >>= 1;
  }
  const mantissa = (sample >> (exponent + 3)) & 0x0f;
  PCM_TO_MULAW_TABLE[i & 0xffff] = ~(sign | (exponent << 4) | mantissa) & 0xff;
}

/**
 * Convert an 8 kHz G.711 mu-law buffer (Twilio inbound) into 16 kHz 16-bit LE PCM (Gemini Live input).
 * @param {Buffer} mulawBuffer
 * @returns {Buffer}
 */
export function mulaw8kToPcm16k(mulawBuffer) {
  const sampleCount = mulawBuffer.length;
  if (sampleCount === 0) return Buffer.alloc(0);

  const out = Buffer.allocUnsafe(sampleCount * 4);
  for (let i = 0; i < sampleCount; i++) {
    const s0 = MULAW_TO_PCM_TABLE[mulawBuffer[i]];
    const s1 =
      i + 1 < sampleCount ? MULAW_TO_PCM_TABLE[mulawBuffer[i + 1]] : s0;
    const mid = (s0 + s1) >> 1;

    out.writeInt16LE(s0, i * 4);
    out.writeInt16LE(mid, i * 4 + 2);
  }
  return out;
}

/**
 * Stateful converter that turns 24 kHz 16-bit LE PCM chunks from Gemini Live
 * into 8 kHz G.711 mu-law buffers for Twilio Media Streams without dropping misaligned boundary bytes.
 */
export class Pcm24kToMulaw8kConverter {
  constructor() {
    this.remainder = Buffer.alloc(0);
  }

  /**
   * @param {Buffer} pcm24kBuffer
   * @returns {Buffer}
   */
  push(pcm24kBuffer) {
    if (!pcm24kBuffer || pcm24kBuffer.length === 0) {
      return Buffer.alloc(0);
    }

    const combined =
      this.remainder.length > 0
        ? Buffer.concat([this.remainder, pcm24kBuffer])
        : pcm24kBuffer;

    // 3 samples at 24 kHz = 6 bytes per 1 output sample at 8 kHz
    const frameBytes = 6;
    const usableBytes = combined.length - (combined.length % frameBytes);
    this.remainder =
      usableBytes < combined.length
        ? Buffer.from(combined.subarray(usableBytes))
        : Buffer.alloc(0);

    if (usableBytes === 0) {
      return Buffer.alloc(0);
    }

    const outCount = usableBytes / frameBytes;
    const out = Buffer.allocUnsafe(outCount);

    for (let i = 0; i < outCount; i++) {
      const offset = i * frameBytes;
      const s0 = combined.readInt16LE(offset);
      const s1 = combined.readInt16LE(offset + 2);
      const s2 = combined.readInt16LE(offset + 4);
      const avg = Math.round((s0 + s1 + s2) / 3);
      out[i] = PCM_TO_MULAW_TABLE[avg & 0xffff];
    }

    return out;
  }

  reset() {
    this.remainder = Buffer.alloc(0);
  }
}

/**
 * Stateless helper for converting a full 24 kHz 16-bit LE PCM buffer to 8 kHz mu-law.
 * @param {Buffer} pcm24kBuffer
 * @returns {Buffer}
 */
export function pcm24kToMulaw8k(pcm24kBuffer) {
  return new Pcm24kToMulaw8kConverter().push(pcm24kBuffer);
}
