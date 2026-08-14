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

/** Inverse of `floatToInt16Interleaved`, for the normalising pass. */
export function int16ToPlanarFloat(pcm: Int16Array, channels: number): Float32Array[] {
  const frames = pcm.length / channels;
  const out = Array.from({ length: channels }, () => new Float32Array(frames));
  let r = 0;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const s = pcm[r++];
      out[c][i] = s / (s < 0 ? 32768 : 32767);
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
 * Where a render's bytes go.
 *
 * The renderer needs three things from a destination: append PCM while
 * rendering, read frames back to measure and normalise, and overwrite frames in
 * place. The File System Access path, the in-memory fallback and the Node
 * scripts all implement this, so the render loop never has to know which it has.
 *
 * Frame offsets are counted in audio frames from the start of the audio data
 * rather than in bytes from the start of the file; the header is the target's
 * problem.
 */
export interface WavTarget {
  /** Write the header. Called once, before any audio. */
  begin(): Promise<void>;
  /** Append interleaved PCM. */
  append(pcm: Int16Array): Promise<void>;
  /** Read frames back. May return fewer frames at the end of the file. */
  readFrames(frameOffset: number, frameCount: number): Promise<Int16Array>;
  /** Overwrite frames already written. */
  writeFrames(frameOffset: number, pcm: Int16Array): Promise<void>;
  /** Patch the header's size fields and close. */
  finish(): Promise<void>;
  /** Give up; leave nothing half-written behind if that is possible. */
  abort(): Promise<void>;
  readonly framesWritten: number;
}

/** Bytes per frame for the format we always write. */
export function frameBytes(channels: number): number {
  return channels * 2;
}

/** Shared bookkeeping: everything a target does that is not I/O. */
export abstract class BaseWavTarget implements WavTarget {
  protected written = 0;

  constructor(
    protected readonly channels: number,
    protected readonly sampleRate: number,
  ) {}

  get framesWritten(): number {
    return this.written;
  }

  get dataBytes(): number {
    return this.written * frameBytes(this.channels);
  }

  async begin(): Promise<void> {
    await this.writeAt(0, wavHeader({
      channels: this.channels,
      sampleRate: this.sampleRate,
      dataBytes: 0,
    }));
  }

  async append(pcm: Int16Array): Promise<void> {
    await this.writeAt(
      WAV_HEADER_BYTES + this.dataBytes,
      pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength) as ArrayBuffer,
    );
    this.written += pcm.length / this.channels;
  }

  async writeFrames(frameOffset: number, pcm: Int16Array): Promise<void> {
    await this.writeAt(
      WAV_HEADER_BYTES + frameOffset * frameBytes(this.channels),
      pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength) as ArrayBuffer,
    );
  }

  async readFrames(frameOffset: number, frameCount: number): Promise<Int16Array> {
    const available = Math.max(0, Math.min(frameCount, this.written - frameOffset));
    if (available === 0) return new Int16Array(0);
    const bytes = await this.readAt(
      WAV_HEADER_BYTES + frameOffset * frameBytes(this.channels),
      available * frameBytes(this.channels),
    );
    return new Int16Array(bytes);
  }

  async finish(): Promise<void> {
    await this.writeAt(RIFF_SIZE_OFFSET, u32(36 + this.dataBytes));
    await this.writeAt(DATA_SIZE_OFFSET, u32(this.dataBytes));
    await this.close();
  }

  abstract abort(): Promise<void>;
  protected abstract writeAt(position: number, data: ArrayBuffer): Promise<void>;
  protected abstract readAt(position: number, length: number): Promise<ArrayBuffer>;
  protected abstract close(): Promise<void>;
}

/**
 * In-memory fallback for browsers without the File System Access API.
 *
 * Long renders can exhaust memory here, which is why the UI warns before using
 * it rather than letting a 90-minute job die at minute 80.
 */
export class MemoryWavTarget extends BaseWavTarget {
  private readonly blocks: Uint8Array[] = [];
  private header = new Uint8Array(WAV_HEADER_BYTES);
  private blob: Blob | null = null;

  protected async writeAt(position: number, data: ArrayBuffer): Promise<void> {
    const bytes = new Uint8Array(data);
    if (position < WAV_HEADER_BYTES) {
      this.header.set(bytes, position);
      return;
    }
    const offset = position - WAV_HEADER_BYTES;
    if (offset === this.blockBytes()) {
      this.blocks.push(bytes);
      return;
    }
    this.overwrite(offset, bytes);
  }

  protected async readAt(position: number, length: number): Promise<ArrayBuffer> {
    const out = new Uint8Array(length);
    let cursor = position - WAV_HEADER_BYTES;
    let written = 0;
    let base = 0;
    for (const block of this.blocks) {
      const end = base + block.length;
      if (cursor < end && written < length) {
        const from = Math.max(0, cursor - base);
        const take = Math.min(block.length - from, length - written);
        out.set(block.subarray(from, from + take), written);
        written += take;
        cursor += take;
      }
      base = end;
      if (written >= length) break;
    }
    return out.buffer;
  }

  private blockBytes(): number {
    let total = 0;
    for (const block of this.blocks) total += block.length;
    return total;
  }

  private overwrite(offset: number, bytes: Uint8Array): void {
    let base = 0;
    let cursor = offset;
    let consumed = 0;
    for (const block of this.blocks) {
      const end = base + block.length;
      if (cursor < end && consumed < bytes.length) {
        const from = cursor - base;
        const take = Math.min(block.length - from, bytes.length - consumed);
        block.set(bytes.subarray(consumed, consumed + take), from);
        consumed += take;
        cursor += take;
      }
      base = end;
      if (consumed >= bytes.length) break;
    }
  }

  protected async close(): Promise<void> {
    this.blob = new Blob(
      [this.header.buffer as ArrayBuffer, ...this.blocks.map((b) => b.buffer as ArrayBuffer)],
      { type: "audio/wav" },
    );
  }

  async abort(): Promise<void> {
    this.blocks.length = 0;
  }

  /** The finished file. Only available after `finish`. */
  get result(): Blob | null {
    return this.blob;
  }
}
