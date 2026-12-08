import { NextResponse } from "next/server";
import { PERSONALITIES } from "@/lib/personalities";
import { ProfileStorageUnavailableError, profileStorageMode, readProfileData } from "@/lib/profile-data-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const profileData = await readProfileData();
    if (!profileData || typeof profileData !== "object" || !("users" in profileData)) {
      return NextResponse.json({ detail: "personal_data.json has an invalid profile structure." }, { status: 500 });
    }
    return NextResponse.json({
      personalities: PERSONALITIES,
      profiles: profileData.users,
      configured: Boolean(process.env.GROQ_API_KEY?.trim()),
      storageMode: profileStorageMode(),
    });
  } catch (cause) {
    if (cause instanceof ProfileStorageUnavailableError) {
      return NextResponse.json({ detail: cause.message }, { status: 503 });
    }
    return NextResponse.json({ detail: "Could not read personal_data.json." }, { status: 500 });
  }
}
