/**
 * Streaming WAV writer.
 *
 * A WAV header has to state how many bytes of audio follow it, which we do not
 * know until the last chunk is written. So we write the header with zeroes,
 * append PCM as it arrives, then seek back and patch the two size fields. That
 * is what keeps peak memory flat regardless of track length: no chunk is ever
 * held once it has been written.
 */

export interface WavFormat {
  channels: number;
  sampleRate: number;
  /** Bytes of PCM data. Zero while streaming; patched at the end. */
  dataBytes: number;
}

const HEADER_BYTES = 44;
const BITS_PER_SAMPLE = 16;

export function wavHeader({ channels, sampleRate, dataBytes }: WavFormat): ArrayBuffer {
  const buffer = new ArrayBuffer(HEADER_BYTES);
  const view = new DataView(buffer);
  const blockAlign = (channels * BITS_PER_SAMPLE) / 8;

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, "WAVE");

  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // format = PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, BITS_PER_SAMPLE, true);

  writeAscii(view, 36, "data");
  view.setUint32(40, dataBytes, true);
  return buffer;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

/** Little-endian uint32, for patching the header's size fields. */
export function u32(value: number): ArrayBuffer {
  const buffer = new ArrayBuffer(4);
  new DataView(buffer).setUint32(0, value >>> 0, true);
  return buffer;
}

export const WAV_HEADER_BYTES = HEADER_BYTES;
/** Byte offset of the RIFF chunk size field. */
export const RIFF_SIZE_OFFSET = 4;
/** Byte offset of the data chunk size field. */
export const DATA_SIZE_OFFSET = 40;

/**
 * Interleave planar float channels into 16-bit PCM.
 *
 * No dither: it would be the only non-deterministic step in the pipeline unless
 * it were seeded, and at -14 LUFS the quantisation noise is far below the vinyl
 * texture that is deliberately in the mix anyway.
 */
export function floatToInt16Interleaved(channels: Float32Array[]): Int16Array {
  const channelCount = channels.length;
  const frames = channels[0].length;
  const out = new Int16Array(frames * channelCount);
  let w = 0;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channelCount; c++) {
      const s = channels[c][i];
      const clamped = s > 1 ? 1 : s < -1 ? -1 : s;
      out[w++] = Math.round(clamped * (clamped < 0 ? 32768 : 32767));
    }
  }
  return out;
}

/** One-shot encode for the in-memory fallback path. */
export function encodeWav(channels: Float32Array[], sampleRate: number): Blob {
  const pcm = floatToInt16Interleaved(channels);
  const header = wavHeader({ channels: channels.length, sampleRate, dataBytes: pcm.byteLength });
  return new Blob([header, pcm.buffer as ArrayBuffer], { type: "audio/wav" });
}

/**
 * Where a WAV writer sends its bytes. The File System Access path and the
 * in-memory fallback both implement this, so the render loop does not care
 * which one it has.
 */
export interface WavSink {
  write(data: ArrayBuffer | Int16Array): Promise<void>;
  /** Overwrite bytes at an absolute position. Used to patch the header. */
  patch(position: number, data: ArrayBuffer): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

/** Wraps a sink and keeps the header honest. */
export class WavWriter {
  private written = 0;
  private closed = false;

  constructor(
    private readonly sink: WavSink,
    private readonly channels: number,
    private readonly sampleRate: number,
  ) {}

  async begin(): Promise<void> {
    await this.sink.write(wavHeader({
      channels: this.channels,
      sampleRate: this.sampleRate,
      dataBytes: 0,
    }));
  }

  async writeChunk(pcm: Int16Array): Promise<void> {
    await this.sink.write(pcm);
    this.written += pcm.byteLength;
  }

  /** Bytes of audio written so far. */
  get dataBytes(): number {
    return this.written;
  }

  get frames(): number {
    return this.written / (this.channels * 2);
  }

  async finish(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.sink.patch(RIFF_SIZE_OFFSET, u32(36 + this.written));
    await this.sink.patch(DATA_SIZE_OFFSET, u32(this.written));
    await this.sink.close();
  }

  async abort(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.sink.abort();
  }
}
