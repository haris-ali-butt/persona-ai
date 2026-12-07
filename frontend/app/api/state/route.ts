import { NextResponse } from "next/server";
import { PERSONALITIES } from "@/lib/personalities";
import profileData from "../../../personal_data.json";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    personalities: PERSONALITIES,
    profiles: profileData.users,
    configured: Boolean(process.env.GROQ_API_KEY),
  });
}
