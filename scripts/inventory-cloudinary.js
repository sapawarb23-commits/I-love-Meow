// Read-only Cloudinary inventory for I Love Meow's uploaded image folders.
// Lists metadata only; it does not download, modify, or delete assets.
const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();

if (!cloudName || !apiKey || !apiSecret) {
  throw new Error("Missing CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, or CLOUDINARY_API_SECRET GitHub Actions secret.");
}

const allowedFolders = [
  "ilovemeow/avatars/",
  "ilovemeow/covers/",
  "ilovemeow/posts/",
];

const totals = {
  assets: 0,
  bytes: 0,
  folders: Object.fromEntries(allowedFolders.map((folder) => [folder.replace("ilovemeow/", "").replace("/", ""), { assets: 0, bytes: 0 }])),
};

let nextCursor = null;
let pages = 0;
const auth = Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");

do {
  const url = new URL(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/resources/image/upload`);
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
  if (!Array.isArray(data.resources)) {
    throw new Error("Cloudinary returned an unexpected inventory response; refusing to report an incomplete inventory.");
  }

  for (const asset of data.resources) {
    const publicId = asset.public_id;
    const folder = allowedFolders.find((candidate) => typeof publicId === "string" && publicId.startsWith(candidate));
    if (!folder) {
      throw new Error("An image under ilovemeow/ was found outside the three expected application folders. Inventory stopped so it cannot silently omit assets.");
    }
    const bytes = Number(asset.bytes);
    if (!Number.isSafeInteger(bytes) || bytes < 0) {
      throw new Error("Cloudinary returned an invalid file size; inventory stopped.");
    }

    const key = folder.replace("ilovemeow/", "").replace("/", "");
    totals.assets += 1;
    totals.bytes += bytes;
    totals.folders[key].assets += 1;
    totals.folders[key].bytes += bytes;
  }

  nextCursor = data.next_cursor || null;
  pages += 1;
  if (pages > 10000) throw new Error("Pagination safety limit reached; inventory may be incomplete.");
} while (nextCursor);

if (totals.assets === 0) {
  throw new Error("Cloudinary returned zero images under ilovemeow/. This is treated as a failure, not a successful backup inventory.");
}

const gib = (bytes) => (bytes / (1024 ** 3)).toFixed(3);
const mib = (bytes) => (bytes / (1024 ** 2)).toFixed(2);

console.log("Cloudinary inventory completed. No assets were changed.");
console.log(`Images: ${totals.assets}`);
console.log(`Total size: ${totals.bytes} bytes (${mib(totals.bytes)} MiB / ${gib(totals.bytes)} GiB)`);
for (const [folder, values] of Object.entries(totals.folders)) {
  console.log(`${folder}: ${values.assets} images, ${values.bytes} bytes (${mib(values.bytes)} MiB)`);
}

if (process.env.GITHUB_STEP_SUMMARY) {
  const fs = await import("node:fs/promises");
  const lines = [
    "## Cloudinary image inventory",
    "",
    "**Read-only result:** no images were downloaded, changed, or deleted.",
    "",
    `- Total images: **${totals.assets}**`,
    `- Total original size: **${totals.bytes} bytes (${mib(totals.bytes)} MiB / ${gib(totals.bytes)} GiB)**`,
    "",
    "| Folder | Images | Original size |",
    "|---|---:|---:|",
    ...Object.entries(totals.folders).map(([folder, values]) => `| ${folder} | ${values.assets} | ${mib(values.bytes)} MiB |`),
    "",
    "This is an inventory only. It is not an image backup.",
  ];
  await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
}
