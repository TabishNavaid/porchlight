/**
 * A WavTarget backed by a plain file descriptor.
 *
 * Only used by the command-line scripts and the tests; the browser uses the
 * File System Access target. Both go through the same `BaseWavTarget`, so what
 * these scripts prove about the render pipeline holds for the app.
 */

import { open, unlink, type FileHandle } from "node:fs/promises";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";

import { BaseWavTarget } from "@/render/wav";

export class NodeWavTarget extends BaseWavTarget {
  private constructor(
    private readonly file: FileHandle,
    private readonly path: string,
    channels: number,
    sampleRate: number,
  ) {
    super(channels, sampleRate);
  }

  static async create(path: string, channels: number, sampleRate: number): Promise<NodeWavTarget> {
    await mkdir(dirname(path), { recursive: true });
    const file = await open(path, "w+");
    return new NodeWavTarget(file, path, channels, sampleRate);
  }

  protected async writeAt(position: number, data: ArrayBuffer): Promise<void> {
    await this.file.write(new Uint8Array(data), 0, data.byteLength, position);
  }

  protected async readAt(position: number, length: number): Promise<ArrayBuffer> {
    const buffer = new Uint8Array(length);
    const { bytesRead } = await this.file.read(buffer, 0, length, position);
    return buffer.buffer.slice(0, bytesRead);
  }

  protected async close(): Promise<void> {
    await this.file.close();
  }

  async abort(): Promise<void> {
    await this.file.close().catch(() => {});
    await unlink(this.path).catch(() => {});
  }
}
