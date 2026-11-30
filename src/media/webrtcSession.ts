import {
  decodePcmuFrame,
  encodePcmuFrame,
  PCMU_FRAME_SAMPLES,
  PCMU_SAMPLE_RATE,
} from "./pcmu";

export type MediaSessionOptions = {
  backendURL: string;
  callId: string;
  apiToken?: string;
  iceServers?: RTCIceServer[];
  onStatus?: (status: string) => void;
  onError?: (err: Error) => void;
};

type SignalMsg = {
  type: string;
  sdp?: string;
  candidate?: RTCIceCandidateInit;
  error?: string;
};

/**
 * Attaches local mic/speaker to the Voicee hub via WebRTC data channel "audio"
 * carrying PCMU 8 kHz / 20 ms frames. Retries until the server has a pending Open.
 */
export async function attachCallMedia(opts: MediaSessionOptions): Promise<() => void> {
  const iceServers = opts.iceServers ?? [{ urls: "stun:stun.l.google.com:19302" }];
  const deadline = Date.now() + 55_000;
  let lastErr: Error | null = null;

  while (Date.now() < deadline) {
    try {
      opts.onStatus?.("connecting");
      const stop = await connectOnce(opts, iceServers);
      opts.onStatus?.("connected");
      return stop;
    } catch (e) {
      lastErr = e instanceof Error ? e : new Error(String(e));
      opts.onStatus?.(`retry: ${lastErr.message}`);
      await sleep(500);
    }
  }
  const err = lastErr ?? new Error("webrtc attach timeout");
  opts.onError?.(err);
  throw err;
}

async function connectOnce(opts: MediaSessionOptions, iceServers: RTCIceServer[]): Promise<() => void> {
  const wsURL = buildMediaWSURL(opts.backendURL, opts.callId, opts.apiToken);
  const ws = await openWS(wsURL);

  const pc = new RTCPeerConnection({ iceServers });
  const dc = pc.createDataChannel("audio", { ordered: true });

  const localStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: false,
  });

  // Browsers typically run AudioContext at 48 kHz; resample to PCMU 8 kHz.
  const audioCtx = new AudioContext();
  const inputRate = audioCtx.sampleRate;
  const source = audioCtx.createMediaStreamSource(localStream);
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  const playbackGain = audioCtx.createGain();
  playbackGain.gain.value = 1;
  playbackGain.connect(audioCtx.destination);

  let closed = false;
  let captureFloat: number[] = [];
  let pcm8kPending: number[] = [];
  let nextPlayAt = 0;

  processor.onaudioprocess = (ev) => {
    if (closed || dc.readyState !== "open") return;
    const input = ev.inputBuffer.getChannelData(0);
    for (let i = 0; i < input.length; i++) {
      captureFloat.push(input[i]!);
    }

    const converted = downsampleToInt16(captureFloat, inputRate, PCMU_SAMPLE_RATE);
    const consumedNative = Math.min(
      captureFloat.length,
      Math.floor(converted.length * (inputRate / PCMU_SAMPLE_RATE)),
    );
    captureFloat = captureFloat.slice(consumedNative);

    for (let i = 0; i < converted.length; i++) {
      pcm8kPending.push(converted[i]!);
    }
    while (pcm8kPending.length >= PCMU_FRAME_SAMPLES) {
      const frame = encodePcmuFrame(pcm8kPending.splice(0, PCMU_FRAME_SAMPLES));
      try {
        // Copy into a detached ArrayBuffer so send() accepts the buffer type.
        const wire = new Uint8Array(frame);
        dc.send(wire.buffer);
      } catch {
        /* channel closing */
      }
    }
  };

  // Keep the processor graph alive without monitoring local mic in speakers.
  const silent = audioCtx.createGain();
  silent.gain.value = 0;
  source.connect(processor);
  processor.connect(silent);
  silent.connect(audioCtx.destination);

  dc.onmessage = (ev) => {
    if (closed) return;
    const data = ev.data;
    void (async () => {
      let bytes: Uint8Array;
      if (data instanceof ArrayBuffer) {
        bytes = new Uint8Array(data);
      } else if (data instanceof Blob) {
        bytes = new Uint8Array(await data.arrayBuffer());
      } else {
        return;
      }
      const pcm = decodePcmuFrame(bytes);
      const buf = audioCtx.createBuffer(1, pcm.length, PCMU_SAMPLE_RATE);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) {
        ch[i] = pcm[i]! / 0x8000;
      }
      const node = audioCtx.createBufferSource();
      node.buffer = buf;
      node.connect(playbackGain);
      const now = audioCtx.currentTime;
      const startAt = Math.max(now + 0.02, nextPlayAt);
      node.start(startAt);
      nextPlayAt = startAt + buf.duration;
    })();
  };

  const pendingRemoteIce: RTCIceCandidateInit[] = [];
  let remoteSet = false;

  pc.onicecandidate = (ev) => {
    if (!ev.candidate || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: "ice", candidate: ev.candidate.toJSON() }));
  };

  const ready = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("signaling timeout")), 20_000);
    ws.onmessage = (msg) => {
      let parsed: SignalMsg;
      try {
        parsed = JSON.parse(String(msg.data)) as SignalMsg;
      } catch {
        return;
      }
      void (async () => {
        try {
          if (parsed.type === "answer" && parsed.sdp) {
            await pc.setRemoteDescription({ type: "answer", sdp: parsed.sdp });
            remoteSet = true;
            for (const c of pendingRemoteIce) {
              await pc.addIceCandidate(c);
            }
            pendingRemoteIce.length = 0;
          } else if (parsed.type === "ice" && parsed.candidate) {
            if (!remoteSet) {
              pendingRemoteIce.push(parsed.candidate);
            } else {
              await pc.addIceCandidate(parsed.candidate);
            }
          } else if (parsed.type === "ready") {
            clearTimeout(timer);
            resolve();
          } else if (parsed.type === "error") {
            clearTimeout(timer);
            reject(new Error(parsed.error || "server media error"));
          }
        } catch (e) {
          clearTimeout(timer);
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      })();
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error("media websocket error"));
    };
    ws.onclose = () => {
      clearTimeout(timer);
      if (!closed) reject(new Error("media websocket closed"));
    };
  });

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  ws.send(JSON.stringify({ type: "offer", sdp: offer.sdp }));

  await ready;

  return () => {
    closed = true;
    try {
      processor.disconnect();
      source.disconnect();
    } catch {
      /* ignore */
    }
    localStream.getTracks().forEach((t) => t.stop());
    void audioCtx.close();
    try {
      dc.close();
    } catch {
      /* ignore */
    }
    try {
      pc.close();
    } catch {
      /* ignore */
    }
    try {
      ws.close();
    } catch {
      /* ignore */
    }
  };
}

function downsampleToInt16(input: number[], fromRate: number, toRate: number): Int16Array {
  if (fromRate === toRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]!));
      out[i] = (s < 0 ? s * 0x8000 : s * 0x7fff) | 0;
    }
    return out;
  }
  const ratio = fromRate / toRate;
  const outLen = Math.floor(input.length / ratio);
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const src = i * ratio;
    const i0 = Math.floor(src);
    const i1 = Math.min(i0 + 1, input.length - 1);
    const frac = src - i0;
    const sample = input[i0]! * (1 - frac) + input[i1]! * frac;
    const s = Math.max(-1, Math.min(1, sample));
    out[i] = (s < 0 ? s * 0x8000 : s * 0x7fff) | 0;
  }
  return out;
}

function buildMediaWSURL(backendURL: string, callId: string, token?: string): string {
  const base = backendURL.replace(/^http/, "ws").replace(/\/$/, "");
  const u = new URL(`${base}/ws/media`);
  u.searchParams.set("callId", callId);
  if (token) u.searchParams.set("token", token);
  return u.toString();
}

function openWS(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("ws connect timeout"));
    }, 8_000);
    ws.onopen = () => {
      clearTimeout(timer);
      resolve(ws);
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error("ws connect failed"));
    };
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
