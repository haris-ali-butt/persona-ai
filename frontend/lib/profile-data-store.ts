import { randomUUID } from "node:crypto";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

let writeQueue: Promise<void> = Promise.resolve();

export async function readProfileData(): Promise<unknown> {
  return JSON.parse(await readFile(join(process.cwd(), "personal_data.json"), "utf8"));
}

export function serializeProfileDataWrites<T>(operation: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(operation);
  writeQueue = result.then(() => undefined, () => undefined);
  return result;
}

export async function writeProfileData(data: unknown): Promise<void> {
  const dataPath = join(process.cwd(), "personal_data.json");
  const temporaryPath = join(dirname(dataPath), `${basename(dataPath)}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporaryPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
    await rename(temporaryPath, dataPath);
  } catch (cause) {
    await unlink(temporaryPath).catch(() => undefined);
    throw cause;
  }
}
