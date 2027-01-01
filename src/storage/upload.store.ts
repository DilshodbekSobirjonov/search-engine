import { createWriteStream } from 'node:fs';
import { mkdir, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { type Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { uploadsDirectory } from '../config/paths.ts';
import { AppError } from '../utils/app-error.ts';
import { log, logError, toMiB } from '../utils/logger.ts';

export interface UploadedFile {
  filePath: string;
  size: number;
}

export async function saveUpload(stream: Readable, maxBytes: number, expectedBytes?: number): Promise<UploadedFile> {
  await mkdir(uploadsDirectory, { recursive: true });
  const filePath = path.join(uploadsDirectory, `${randomUUID()}.upload`);
  let size = 0;
  let lastLog = 0;
  const started = Date.now();
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      size += chunk.length;
      if (size > maxBytes) return callback(new AppError(413, 'File exceeds the upload limit'));
      if (size - lastLog >= 16 * 1024 * 1024) {
        lastLog = size;
        log('Upload', 'Receiving file', { receivedMiB: toMiB(size), totalMiB: expectedBytes !== undefined ? toMiB(expectedBytes) : undefined,
          percent: expectedBytes ? Math.floor(size / expectedBytes * 100) : undefined });
      }
      callback(null, chunk);
    },
  });
  try {
    await pipeline(stream, meter, createWriteStream(filePath, { flags: 'wx' }));
    if (!size) throw new AppError(400, 'Empty document');
    if (expectedBytes !== undefined && expectedBytes !== size) throw new AppError(400, 'Incomplete upload');
    log('Upload', 'File saved to temporary storage', { sizeMiB: toMiB(size), durationMs: Date.now() - started });
    return { filePath, size };
  } catch (error) {
    await removeUpload(filePath);
    logError('Upload', 'Failed to receive file', error);
    throw error;
  }
}

export async function removeUpload(filePath: string): Promise<void> {
  try {
    await unlink(filePath);
    log('Upload', 'Temporary file removed');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') logError('Upload', 'Could not remove temporary file', error);
  }
}
