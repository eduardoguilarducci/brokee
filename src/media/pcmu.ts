/** G.711 µ-law helpers for PCMU 8 kHz frames (160 bytes = 20 ms). */

const BIAS = 0x84;
const CLIP = 32635;

const encodeTable = (() => {
  const table = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    // Not used as full table; encodeInt16 walks segments.
  }
  return table;
})();
void encodeTable;

/** Encode one little-endian int16 PCM sample to µ-law. */
export function linearToMulaw(sample: number): number {
  let sign = (sample >> 8) & 0x80;
  if (sign) sample = -sample;
  if (sample > CLIP) sample = CLIP;
  sample += BIAS;
  let exponent = 7;
  for (let expMask = 0x4000; (sample & expMask) === 0 && exponent > 0; exponent--, expMask >>= 1) {
    /* find segment */
  }
  const mantissa = (sample >> (exponent + 3)) & 0x0f;
  const mulaw = ~(sign | (exponent << 4) | mantissa) & 0xff;
  return mulaw;
}

/** Decode one µ-law byte to int16 PCM. */
export function mulawToLinear(mulaw: number): number {
  mulaw = ~mulaw & 0xff;
  const sign = mulaw & 0x80;
  const exponent = (mulaw >> 4) & 0x07;
  const mantissa = mulaw & 0x0f;
  let sample = ((mantissa << 3) + BIAS) << exponent;
  sample -= BIAS;
  return sign ? -sample : sample;
}

export const PCMU_FRAME_SAMPLES = 160;
export const PCMU_FRAME_BYTES = 160;
export const PCMU_SAMPLE_RATE = 8000;

export function encodePcmuFrame(pcm: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    out[i] = linearToMulaw(pcm[i]!);
  }
  return out;
}

export function decodePcmuFrame(pcmu: ArrayLike<number>): Int16Array {
  const out = new Int16Array(pcmu.length);
  for (let i = 0; i < pcmu.length; i++) {
    out[i] = mulawToLinear(pcmu[i]!);
  }
  return out;
}
