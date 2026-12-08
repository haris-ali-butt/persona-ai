import { get, put } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

const blobPathname = "persona-ai/personal_data.json";
const etags = new WeakMap<object, string>();
let writeQueue: Promise<void> = Promise.resolve();

export class ProfileStorageUnavailableError extends Error {
  constructor(message = "Vercel storage is not connected. Create a private Blob store in the project Storage tab, connect it to Production and Preview, then redeploy.") {
    super(message);
    this.name = "ProfileStorageUnavailableError";
  }
}

export class ProfileDataConflictError extends Error {
  constructor() {
    super("Profile data changed at the same time. Refresh and try again.");
    this.name = "ProfileDataConflictError";
  }
}

function isVercel() {
  return process.env.VERCEL === "1";
}

function hasBlobConnection() {
  return Boolean(
    process.env.BLOB_READ_WRITE_TOKEN ||
    (process.env.BLOB_STORE_ID && process.env.VERCEL_OIDC_TOKEN),
  );
}

export function profileStorageMode(): "server" | "browser" {
  return isVercel() && !hasBlobConnection() ? "browser" : "server";
}

function localDataPath() {
  return join(process.cwd(), "personal_data.json");
}

async function readBlobData(): Promise<{ data: unknown; etag: string } | null> {
  const blob = await get(blobPathname, { access: "private", useCache: false });
  if (!blob || blob.statusCode !== 200 || !blob.stream) return null;
  const data = JSON.parse(await new Response(blob.stream).text()) as unknown;
  if (typeof data === "object" && data !== null) etags.set(data, blob.blob.etag);
  return { data, etag: blob.blob.etag };
}

async function seedBlobFromSource(): Promise<{ data: unknown; etag: string }> {
  const data: unknown = JSON.parse(await readFile(localDataPath(), "utf8"));
  try {
    await put(blobPathname, `${JSON.stringify(data, null, 2)}\n`, {
      access: "private",
      contentType: "application/json",
    });
  } catch {
    // Another request may have seeded the same blob first. Use that saved copy below.
  }
  const saved = await readBlobData();
  if (saved) return saved;
  throw new ProfileStorageUnavailableError("Could not initialize the private Vercel Blob store.");
}

export async function readProfileData(): Promise<unknown> {
  if (!isVercel()) return JSON.parse(await readFile(localDataPath(), "utf8"));
  if (!hasBlobConnection()) return JSON.parse(await readFile(localDataPath(), "utf8"));

  try {
    return (await readBlobData())?.data ?? (await seedBlobFromSource()).data;
  } catch (cause) {
    if (cause instanceof ProfileStorageUnavailableError) throw cause;
    throw new ProfileStorageUnavailableError("Could not read the private Vercel Blob store. Check its project connection.");
  }
}

export function serializeProfileDataWrites<T>(operation: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(operation);
  writeQueue = result.then(() => undefined, () => undefined);
  return result;
}

export async function writeProfileData(data: unknown): Promise<void> {
  if (isVercel()) {
    if (!hasBlobConnection()) throw new ProfileStorageUnavailableError();
    if (!data || typeof data !== "object") throw new Error("Invalid profile data.");
    const etag = etags.get(data);
    try {
      await put(blobPathname, `${JSON.stringify(data, null, 2)}\n`, {
        access: "private",
        contentType: "application/json",
        allowOverwrite: Boolean(etag),
        ...(etag ? { ifMatch: etag } : {}),
      });
      return;
    } catch (cause) {
      if (cause instanceof Error && /precondition|etag/i.test(`${cause.name} ${cause.message}`)) {
        throw new ProfileDataConflictError();
      }
      throw new ProfileStorageUnavailableError("Could not save to the private Vercel Blob store. Check its project connection and permissions.");
    }
  }

  const dataPath = localDataPath();
  const temporaryPath = join(dirname(dataPath), `${basename(dataPath)}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporaryPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
    await rename(temporaryPath, dataPath);
  } catch (cause) {
    await unlink(temporaryPath).catch(() => undefined);
    throw cause;
  }
}
