import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import {
  ADMIN_D1_BACKUP_BUCKET,
  ADMIN_D1_BACKUP_MAX_EXPORT_BYTES,
  AdminD1BackupError,
  parseAdminD1BackupManifest,
} from "./admin-d1-backup.mjs";

export async function restoreAdminD1BackupFromR2(client, value) {
  const manifest = parseAdminD1BackupManifest(value);
  const workDirectory = await mkdtemp(
    join(tmpdir(), "atlasez-admin-d1-restore-check-"),
  );
  const sqlPath = join(workDirectory, "backup.sql");
  try {
    await chmod(workDirectory, 0o700);
    const downloaded = await downloadBackup(client, manifest, sqlPath);
    const verifierPath = fileURLToPath(
      new URL("../verify-d1-export.mjs", import.meta.url),
    );
    let verified;
    try {
      verified = JSON.parse(
        execFileSync(process.execPath, [verifierPath, sqlPath], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }),
      );
    } catch {
      throw new AdminD1BackupError("backup_restore_integrity_failed");
    }
    if (
      verified.integrity !== "ok" ||
      verified.foreignKeyViolations !== 0 ||
      verified.bytes !== downloaded.bytes ||
      verified.sha256 !== downloaded.sha256
    )
      throw new AdminD1BackupError("backup_restore_integrity_failed");
    return {
      objectKey: manifest.objectKey,
      bytes: downloaded.bytes,
      sha256: downloaded.sha256,
      tableCount: verified.tableCount,
    };
  } finally {
    await rm(workDirectory, { recursive: true, force: true });
  }
}

async function downloadBackup(client, manifest, sqlPath) {
  let response;
  try {
    response = await client.send(
      new GetObjectCommand({
        Bucket: ADMIN_D1_BACKUP_BUCKET,
        Key: manifest.objectKey,
      }),
    );
  } catch {
    throw new AdminD1BackupError("backup_restore_object_read_failed");
  }
  if (!response.Body)
    throw new AdminD1BackupError("backup_restore_object_empty");
  if (
    response.ContentLength !== undefined &&
    response.ContentLength !== manifest.bytes
  )
    throw new AdminD1BackupError("backup_restore_size_mismatch");

  let bytes = 0;
  const hash = createHash("sha256");
  const limitAndHash = new Transform({
    transform(chunk, _encoding, callback) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > ADMIN_D1_BACKUP_MAX_EXPORT_BYTES) {
        callback(new AdminD1BackupError("backup_restore_object_too_large"));
        return;
      }
      hash.update(buffer);
      callback(null, buffer);
    },
  });
  try {
    await pipeline(
      response.Body,
      limitAndHash,
      createWriteStream(sqlPath, { flags: "wx", mode: 0o600 }),
    );
  } catch (error) {
    if (error instanceof AdminD1BackupError) throw error;
    throw new AdminD1BackupError("backup_restore_download_failed");
  }
  const sha256 = hash.digest("hex");
  if (bytes !== manifest.bytes || sha256 !== manifest.sha256)
    throw new AdminD1BackupError("backup_restore_hash_mismatch");
  return { bytes, sha256 };
}
