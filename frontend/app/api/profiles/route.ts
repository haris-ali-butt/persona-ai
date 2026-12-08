import { NextResponse } from "next/server";
import {
  ProfileDataConflictError,
  ProfileStorageUnavailableError,
  readProfileData,
  serializeProfileDataWrites,
  writeProfileData,
} from "@/lib/profile-data-store";

export const runtime = "nodejs";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result.length <= maxLength ? result : null;
}

function readList(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 30) return null;
  const result: string[] = [];
  for (const item of value) {
    const text = readString(item, 100);
    if (text === null) return null;
    if (text) result.push(text);
  }
  return result;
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

  const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
  const education = readString(body.education ?? "", 1000);
  const interests = readList(body.interests ?? []);
  const hobbies = readList(body.hobbies ?? []);
  if (!name || name.length > 80) return error("Enter a profile name up to 80 characters long.", 400);
  if (["__proto__", "prototype", "constructor"].includes(name.toLowerCase())) return error("Choose a different profile name.", 400);
  if (education === null || interests === null || hobbies === null) {
    return error("Education must be under 1,000 characters; interests and hobbies allow up to 30 items of 100 characters each.", 400);
  }

  return serializeProfileDataWrites(async () => {
    try {
      const data = await readProfileData();
      if (!isRecord(data) || !isRecord(data.users)) return error("personal_data.json has an invalid profile structure.", 500);
      const users = data.users;
      const duplicate = Object.keys(users).some((existingName) => existingName.toLowerCase() === name.toLowerCase());
      if (duplicate) return error("A profile with that name already exists.", 409);

      const profile = { name, education, interests, hobbies, memories: [] };
      users[name] = profile;
      await writeProfileData(data);
      return NextResponse.json({ profileName: name, profile });
    } catch (cause) {
      if (cause instanceof ProfileDataConflictError) return error(cause.message, 409);
      if (cause instanceof ProfileStorageUnavailableError) return error(cause.message, 503);
      return error("Could not save the new profile to personal_data.json. Run the app locally and make sure the file is writable.", 500);
    }
  });
}

export async function DELETE(request: Request) {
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
  if (!profileName || profileName.length > 80) return error("Choose a valid profile.", 400);

  return serializeProfileDataWrites(async () => {
    try {
      const data = await readProfileData();
      if (!isRecord(data) || !isRecord(data.users)) return error("personal_data.json has an invalid profile structure.", 500);
      if (!Object.prototype.hasOwnProperty.call(data.users, profileName)) return error("The selected profile no longer exists.", 404);
      delete data.users[profileName];
      await writeProfileData(data);
      return NextResponse.json({ profileName });
    } catch (cause) {
      if (cause instanceof ProfileDataConflictError) return error(cause.message, 409);
      if (cause instanceof ProfileStorageUnavailableError) return error(cause.message, 503);
      return error("Could not delete the profile from personal_data.json. Run the app locally and make sure the file is writable.", 500);
    }
  });
}
