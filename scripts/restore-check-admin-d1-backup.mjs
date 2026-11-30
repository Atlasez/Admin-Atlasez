import {
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import {
  ADMIN_D1_BACKUP_BUCKET,
  ADMIN_D1_BACKUP_ACCOUNT_ID,
  ADMIN_D1_BACKUP_DATABASE_ID,
  ADMIN_D1_BACKUP_MAX_AGE_MS,
  ADMIN_D1_BACKUP_R2_ENDPOINT,
  AdminD1BackupError,
  assertAdminD1BackupGitHubContext,
  parseAdminD1BackupManifest,
} from "./lib/admin-d1-backup.mjs";
import { assertAdminD1BackupExpiration } from "./lib/admin-d1-backup-r2.mjs";
import { restoreAdminD1BackupFromR2 } from "./lib/admin-d1-backup-restore.mjs";

function requiredEnv(name) {
  const value = process.env[name];
  if (typeof value !== "string" || value.length === 0)
    throw new AdminD1BackupError(`environment_${name.toLowerCase()}_missing`);
  return value;
}

async function readObject(client, key, errorCode) {
  let response;
  try {
    response = await client.send(
      new GetObjectCommand({ Bucket: ADMIN_D1_BACKUP_BUCKET, Key: key }),
    );
  } catch {
    throw new AdminD1BackupError(errorCode);
  }
  if (!response.Body) throw new AdminD1BackupError(errorCode);
  try {
    return await response.Body.transformToString();
  } catch {
    throw new AdminD1BackupError(errorCode);
  }
}

async function run() {
  assertAdminD1BackupGitHubContext();
  if (process.env.ADMIN_D1_BACKUP_ENABLED !== "true")
    throw new AdminD1BackupError("backup_not_enabled");
  if (process.env.ADMIN_D1_BACKUP_CONFIRM_RESTORE !== "true")
    throw new AdminD1BackupError("backup_restore_not_confirmed");

  const client = new S3Client({
    region: "auto",
    endpoint: ADMIN_D1_BACKUP_R2_ENDPOINT,
    credentials: {
      accessKeyId: requiredEnv("ADMIN_D1_BACKUP_R2_ACCESS_KEY_ID"),
      secretAccessKey: requiredEnv("ADMIN_D1_BACKUP_R2_SECRET_ACCESS_KEY"),
    },
  });
  try {
    let latest;
    try {
      latest = JSON.parse(
        await readObject(
          client,
          "status/latest-success.json",
          "backup_latest_success_missing",
        ),
      );
    } catch (error) {
      if (error instanceof AdminD1BackupError) throw error;
      throw new AdminD1BackupError("backup_latest_success_invalid");
    }
    if (
      latest.schemaVersion !== 1 ||
      latest.accountId !== ADMIN_D1_BACKUP_ACCOUNT_ID ||
      latest.databaseId !== ADMIN_D1_BACKUP_DATABASE_ID ||
      typeof latest.objectKey !== "string" ||
      latest.manifestKey !== `${latest.objectKey}.manifest.json`
    )
      throw new AdminD1BackupError("backup_target_mismatch");
    const backupAge = Date.now() - Date.parse(latest.completedAt);
    if (
      !Number.isFinite(backupAge) ||
      backupAge < 0 ||
      backupAge > ADMIN_D1_BACKUP_MAX_AGE_MS
    )
      throw new AdminD1BackupError("backup_latest_success_stale");

    let manifest;
    try {
      manifest = parseAdminD1BackupManifest(
        await readObject(client, latest.manifestKey, "backup_manifest_missing"),
      );
    } catch (error) {
      if (error instanceof AdminD1BackupError) throw error;
      throw new AdminD1BackupError("backup_manifest_invalid");
    }
    if (
      manifest.objectKey !== latest.objectKey ||
      manifest.completedAt !== latest.completedAt ||
      manifest.bytes !== latest.bytes ||
      manifest.sha256 !== latest.sha256
    )
      throw new AdminD1BackupError("backup_manifest_mismatch");

    const objectHead = await client.send(
      new HeadObjectCommand({
        Bucket: ADMIN_D1_BACKUP_BUCKET,
        Key: manifest.objectKey,
      }),
    );
    if (
      objectHead.ContentLength !== manifest.bytes ||
      objectHead.Metadata?.sha256 !== manifest.sha256 ||
      objectHead.Metadata?.database_id !== ADMIN_D1_BACKUP_DATABASE_ID
    )
      throw new AdminD1BackupError("backup_object_metadata_mismatch");
    const expiresAt = assertAdminD1BackupExpiration(
      objectHead.Expiration,
      objectHead.LastModified,
    );

    const restored = await restoreAdminD1BackupFromR2(client, manifest);
    console.log(
      JSON.stringify({
        status: "success",
        operation: "isolated-r2-backup-restore-check",
        databaseId: manifest.databaseId,
        completedAt: manifest.completedAt,
        expiresAt,
        ...restored,
        integrity: "ok",
        foreignKeyViolations: 0,
      }),
    );
  } finally {
    client.destroy();
  }
}

run().catch((error) => {
  console.error(
    error instanceof AdminD1BackupError
      ? error.code
      : "backup_restore_check_failed",
  );
  process.exitCode = 1;
});
