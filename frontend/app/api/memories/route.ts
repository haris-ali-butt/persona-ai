import { NextResponse } from "next/server";
import {
  ProfileDataConflictError,
  ProfileStorageUnavailableError,
  readProfileData,
  serializeProfileDataWrites,
  writeProfileData,
} from "@/lib/profile-data-store";

export const runtime = "nodejs";

type Memory = { category: string; information: string };
type Action = "add" | "delete" | "replace";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readMemory(value: unknown): Memory | null {
  if (!isRecord(value)) return null;
  if (typeof value.category !== "string" || typeof value.information !== "string") return null;
  const category = value.category.trim();
  const information = value.information.trim();
  if (!category || !information || category.length > 100 || information.length > 2000) return null;
  return { category, information };
}

function readMemoryList(value: unknown): Memory[] | null {
  if (!Array.isArray(value) || value.length > 100) return null;
  const memories: Memory[] = [];
  for (const item of value) {
    const memory = readMemory(item);
    if (!memory) return null;
    memories.push(memory);
  }
  return memories;
}

function error(message: string, status: number) {
  return NextResponse.json({ detail: message }, { status });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) return error("Request origin is not allowed.", 403);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return error("Invalid request body.", 400);
  }
  if (!isRecord(body)) return error("Invalid request body.", 400);

  const profileName = typeof body.profileName === "string" ? body.profileName.trim() : "";
  const action = body.action;
  if (!profileName || profileName.length > 80) return error("Choose a valid profile.", 400);
  if (action !== "add" && action !== "delete" && action !== "replace") return error("Choose a valid memory action.", 400);

  let memory: Memory | null = null;
  let replacement: Memory[] | null = null;
  if (action === "add") {
    memory = readMemory(body.memory);
    if (!memory) return error("Add a category and memory within the character limits.", 400);
  }
  if (action === "replace") {
    replacement = readMemoryList(body.memories);
    if (!replacement) return error("The memory list is invalid or exceeds the 100-memory limit.", 400);
  }
  if (action === "delete" && (!Number.isInteger(body.index) || (body.index as number) < 0)) {
    return error("Choose a valid memory to delete.", 400);
  }

  return serializeProfileDataWrites(async () => {
    try {
      const data = await readProfileData();
      if (!isRecord(data) || !isRecord(data.users) || !isRecord(data.users[profileName])) {
        return error("The selected profile was not found in personal_data.json.", 404);
      }

      const profile = data.users[profileName];
      const current = readMemoryList(profile.memories ?? []);
      if (!current) return error("This profile has invalid saved memory data.", 500);

      let memories = current;
      if (action === "add") {
        if (memories.length >= 100) return error("This profile has reached the 100-memory limit.", 400);
        memories = [...memories, memory as Memory];
      } else if (action === "delete") {
        const index = body.index as number;
        if (index >= memories.length) return error("That memory no longer exists. Refresh and try again.", 404);
        memories = memories.filter((_, memoryIndex) => memoryIndex !== index);
      } else {
        memories = replacement as Memory[];
      }

      profile.memories = memories;
      await writeProfileData(data);
      return NextResponse.json({ memories });
    } catch (cause) {
      if (cause instanceof ProfileDataConflictError) return error(cause.message, 409);
      if (cause instanceof ProfileStorageUnavailableError) return error(cause.message, 503);
      return error("Could not save memories to personal_data.json. Run the app locally and make sure the file is writable.", 500);
    }
  });
}
