/**
 * File System Access target: renders write straight into a folder the user
 * picked once, with no download prompt per file. Rendering twenty tracks
 * produces twenty files in that folder and no save dialogs.
 *
 * Firefox and Safari do not implement this API. `supportsFileSystemAccess`
 * tells the UI to fall back to accumulating the file in memory, and to warn
 * that long renders may exhaust it. The fallback must never write a broken file
 * without saying so.
 */

import { BaseWavTarget } from "./wav";

declare global {
  interface Window {
    showDirectoryPicker?: (options?: { mode?: "read" | "readwrite"; id?: string }) => Promise<FileSystemDirectoryHandle>;
  }
}

export function supportsFileSystemAccess(): boolean {
  return typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";
}

/** Ask for an output folder. Returns null if the user cancels. */
export async function pickOutputFolder(): Promise<FileSystemDirectoryHandle | null> {
  if (!supportsFileSystemAccess()) return null;
  try {
    return await window.showDirectoryPicker!({ mode: "readwrite", id: "porchlight-output" });
  } catch {
    return null; // the user dismissed the picker
  }
}

/** Whether write permission on a folder is still held from an earlier visit. */
export async function hasWritePermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const withPermissions = handle as FileSystemDirectoryHandle & {
    queryPermission?: (d: { mode: string }) => Promise<PermissionState>;
  };
  if (!withPermissions.queryPermission) return true;
  return (await withPermissions.queryPermission({ mode: "readwrite" })) === "granted";
}

/** Re-request write permission. Must be called from a user gesture. */
export async function requestWritePermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const withPermissions = handle as FileSystemDirectoryHandle & {
    requestPermission?: (d: { mode: string }) => Promise<PermissionState>;
  };
  if (!withPermissions.requestPermission) return true;
  return (await withPermissions.requestPermission({ mode: "readwrite" })) === "granted";
}

/**
 * A WAV being written into a directory handle.
 *
 * The writable stream is opened lazily and closed whenever a read is needed,
 * because a file's contents are only visible to `getFile` once the stream that
 * wrote them has been closed. The normalising pass reads and writes in large
 * blocks, so this costs a handful of flushes rather than one per buffer.
 */
export class FileSystemWavTarget extends BaseWavTarget {
  private writable: FileSystemWritableFileStream | null = null;
  private aborted = false;

  private constructor(
    private readonly handle: FileSystemFileHandle,
    channels: number,
    sampleRate: number,
  ) {
    super(channels, sampleRate);
  }

  static async create(
    directory: FileSystemDirectoryHandle,
    fileName: string,
    channels: number,
    sampleRate: number,
  ): Promise<FileSystemWavTarget> {
    const handle = await directory.getFileHandle(fileName, { create: true });
    return new FileSystemWavTarget(handle, channels, sampleRate);
  }

  private async ensureWritable(): Promise<FileSystemWritableFileStream> {
    if (!this.writable) {
      this.writable = await this.handle.createWritable({ keepExistingData: true });
    }
    return this.writable;
  }

  private async flush(): Promise<void> {
    if (this.writable) {
      await this.writable.close();
      this.writable = null;
    }
  }

  protected async writeAt(position: number, data: ArrayBuffer): Promise<void> {
    if (this.aborted) throw new Error("render target aborted");
    const writable = await this.ensureWritable();
    await writable.write({ type: "write", position, data });
  }

  protected async readAt(position: number, length: number): Promise<ArrayBuffer> {
    await this.flush();
    const file = await this.handle.getFile();
    return file.slice(position, position + length).arrayBuffer();
  }

  protected async close(): Promise<void> {
    await this.flush();
  }

  async abort(): Promise<void> {
    this.aborted = true;
    try {
      if (this.writable) await this.writable.abort();
    } catch {
      /* the stream may already be gone */
    }
    this.writable = null;
  }

  get fileHandle(): FileSystemFileHandle {
    return this.handle;
  }
}

/** A plain text file beside the audio. The description block lands this way. */
export async function writeText(
  directory: FileSystemDirectoryHandle,
  fileName: string,
  text: string,
): Promise<void> {
  const handle = await directory.getFileHandle(fileName, { create: true });
  const writable = await handle.createWritable();
  await writable.write(new Blob([text], { type: "text/plain" }));
  await writable.close();
}

/** Write the JSON sidecar next to the WAV. */
export async function writeSidecar(
  directory: FileSystemDirectoryHandle,
  fileName: string,
  data: unknown,
): Promise<void> {
  const handle = await directory.getFileHandle(fileName, { create: true });
  const writable = await handle.createWritable();
  await writable.write(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  await writable.close();
}
