// Back up original Cloudinary images to private Backblaze B2.
// Only reads Cloudinary and writes new/verified backup objects to B2.
// It never changes or deletes Cloudinary assets or existing B2 objects.
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { execFile as execFileCallback } from "node:child_process";

const execFile = promisify(execFileCallback);
const required = [
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "B2_KEY_ID",
  "B2_APPLICATION_KEY",
  "B2_BUCKET",
  "B2_REGION",
];
for (const name of required) {
  if (!process.env[name]?.trim()) throw new Error(`Missing required environment variable: ${name}`);
}
const env = Object.fromEntries(required.map((name) => [name, process.env[name].trim()]));
if (/\s/.test(env.B2_KEY_ID) || /\s/.test(env.B2_APPLICATION_KEY)) {
  throw new Error("B2 credential contains internal whitespace; re-save the GitHub secret without spaces or line breaks.");
}

process.env.AWS_ACCESS_KEY_ID = env.B2_KEY_ID;
process.env.AWS_SECRET_ACCESS_KEY = env.B2_APPLICATION_KEY;
process.env.AWS_DEFAULT_REGION = env.B2_REGION;
process.env.AWS_EC2_METADATA_DISABLED = "true";

const endpoint = `https://s3.${env.B2_REGION}.backblazeb2.com`;
const auth = Buffer.from(`${env.CLOUDINARY_API_KEY}:${env.CLOUDINARY_API_SECRET}`).toString("base64");
const allowedPublicId = /^ilovemeow\/(avatars|covers|posts)\/[A-Za-z0-9_./-]+$/;
const allowedFormat = /^[a-z0-9]{2,8}$/i;
const maxAssetBytes = 50 * 1024 * 1024;
const workDir = await mkdtemp(join(tmpdir(), "ilovemeow-cloudinary-backup-"));
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "").replace("T", "T").replace("Z", "Z");

async function aws(args) {
  return execFile("aws", args, { maxBuffer: 10 * 1024 * 1024 });
}
async function headObject(key) {
  try {
    const { stdout } = await aws(["s3api", "head-object", "--bucket", env.B2_BUCKET, "--key", key, "--endpoint-url", endpoint, "--output", "json"]);
    return JSON.parse(stdout);
  } catch (error) {
    const detail = `${error.stderr || ""} ${error.stdout || ""}`;
    if (/404|Not Found|NoSuchKey|Not Found/i.test(detail)) return null;
    throw error;
  }
}
async function uploadAndVerify(filePath, key, expectedBytes, metadata) {
  const existing = await headObject(key);
  if (existing &&
      Number(existing.ContentLength) === expectedBytes &&
      existing.ServerSideEncryption === "AES256" &&
      Object.entries(metadata).every(([name, value]) => existing.Metadata?.[name.toLowerCase()] === value)) {
    console.log(`Already backed up and verified: ${key}`);
    return "already-present";
  }

  const metadataArg = Object.entries(metadata).map(([name, value]) => `${name}=${value}`).join(",");
  await aws(["s3", "cp", filePath, `s3://${env.B2_BUCKET}/${key}`, "--endpoint-url", endpoint, "--no-progress", "--metadata", metadataArg]);
  const uploaded = await headObject(key);
  if (!uploaded ||
      Number(uploaded.ContentLength) !== expectedBytes ||
      uploaded.ServerSideEncryption !== "AES256" ||
      !Object.entries(metadata).every(([name, value]) => uploaded.Metadata?.[name.toLowerCase()] === value)) {
    throw new Error(`B2 verification failed for ${key} (size, SHA-256 metadata, or AES-256 encryption mismatch).`);
  }
  console.log(`Uploaded and verified: ${key} (${expectedBytes} bytes, AES256)`);
  return "uploaded";
}

try {
  let nextCursor = null;
  let pages = 0;
  const assets = [];
  do {
    const url = new URL(`https://api.cloudinary.com/v1_1/${encodeURIComponent(env.CLOUDINARY_CLOUD_NAME)}/resources/image/upload`);
    url.searchParams.set("prefix", "ilovemeow/");
    url.searchParams.set("max_results", "500");
    if (nextCursor) url.searchParams.set("next_cursor", nextCursor);
    const response = await fetch(url, {
      headers: { Authorization: `Basic ${auth}`, Accept: "application/json" },
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Cloudinary Admin API returned HTTP ${response.status}: ${detail.slice(0, 500)}`);
    }
    const data = await response.json();
    if (!Array.isArray(data.resources)) throw new Error("Unexpected Cloudinary response; refusing to create an incomplete backup.");
    assets.push(...data.resources);
    nextCursor = data.next_cursor || null;
    pages += 1;
    if (pages > 10000) throw new Error("Cloudinary pagination safety limit reached.");
  } while (nextCursor);

  if (assets.length === 0) throw new Error("Cloudinary returned zero images; refusing to report a successful empty backup.");

  let totalBytes = 0;
  let uploadedCount = 0;
  let alreadyPresentCount = 0;
  const manifestAssets = [];

  for (const asset of assets) {
    const publicId = asset.public_id;
    const format = String(asset.format || "").toLowerCase();
    const version = String(asset.version || "");
    const expectedBytes = Number(asset.bytes);
    const sourceUrl = new URL(asset.secure_url || "");

    if (typeof publicId !== "string" || !allowedPublicId.test(publicId) || publicId.split("/").includes("..")) {
      throw new Error("Cloudinary returned an unexpected public_id; refusing to back up outside the approved image folders.");
    }
    if (!allowedFormat.test(format) || !/^\d+$/.test(version)) throw new Error(`Invalid format or version for ${publicId}.`);
    if (!Number.isSafeInteger(expectedBytes) || expectedBytes <= 0 || expectedBytes > maxAssetBytes) {
      throw new Error(`Invalid or over-limit image size for ${publicId}.`);
    }
    if (sourceUrl.protocol !== "https:" || sourceUrl.hostname !== "res.cloudinary.com") {
      throw new Error(`Unexpected Cloudinary image URL for ${publicId}; refusing to download it.`);
    }

    const response = await fetch(sourceUrl, { signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw new Error(`Image download failed for ${publicId}: HTTP ${response.status}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length !== expectedBytes) throw new Error(`Downloaded size mismatch for ${publicId}: expected ${expectedBytes}, got ${buffer.length}.`);

    const sha256 = createHash("sha256").update(buffer).digest("hex");
    const localPath = join(workDir, `${manifestAssets.length}.${format}`);
    await writeFile(localPath, buffer, { mode: 0o600 });
    const key = `cloudinary/assets/${publicId}/v${version}.${format}`;
    const status = await uploadAndVerify(localPath, key, expectedBytes, {
      sha256,
      "cloudinary-version": version,
    });
    if (status === "uploaded") uploadedCount += 1;
    else alreadyPresentCount += 1;

    totalBytes += expectedBytes;
    manifestAssets.push({
      public_id: publicId,
      version: Number(version),
      format,
      bytes: expectedBytes,
      sha256,
      b2_key: key,
      created_at: asset.created_at || null,
    });
  }

  const manifest = {
    schema_version: 1,
    created_at: new Date().toISOString(),
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    total_images: manifestAssets.length,
    total_bytes: totalBytes,
    assets: manifestAssets,
  };
  const manifestPath = join(workDir, "manifest.json");
  const manifestBuffer = Buffer.from(JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(manifestPath, manifestBuffer, { mode: 0o600 });
  const manifestHash = createHash("sha256").update(manifestBuffer).digest("hex");
  const manifestKey = `cloudinary/manifests/manifest-${stamp}.json`;
  await uploadAndVerify(manifestPath, manifestKey, manifestBuffer.length, { sha256: manifestHash });

  const mib = (bytes) => (bytes / (1024 * 1024)).toFixed(2);
  console.log("SUCCESS: Cloudinary images backed up and verified in private Backblaze B2.");
  console.log(`Images: ${manifestAssets.length}; uploaded now: ${uploadedCount}; already present: ${alreadyPresentCount}`);
  console.log(`Original image size: ${totalBytes} bytes (${mib(totalBytes)} MiB)`);
  console.log(`Manifest: s3://${env.B2_BUCKET}/${manifestKey}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const fs = await import("node:fs/promises");
    const lines = [
      "## Cloudinary off-site image backup",
      "",
      "**Result:** every listed image was downloaded from Cloudinary and its B2 object size, SHA-256 metadata, and AES-256 server-side encryption were verified.",
      "",
      `- Images: **${manifestAssets.length}**`,
      `- Uploaded in this run: **${uploadedCount}**`,
      `- Already present and verified: **${alreadyPresentCount}**`,
      `- Original image size: **${totalBytes} bytes (${mib(totalBytes)} MiB)**`,
      `- Manifest: \`s3://${env.B2_BUCKET}/${manifestKey}\``,
      "",
      "No Cloudinary assets or existing B2 objects were deleted or modified. A timestamped manifest was stored with this backup.",
    ];
    await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  }
} finally {
  await rm(workDir, { recursive: true, force: true });
}
