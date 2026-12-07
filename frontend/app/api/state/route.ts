import { NextResponse } from "next/server";
import { PERSONALITIES } from "@/lib/personalities";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    personalities: PERSONALITIES,
    configured: Boolean(process.env.GROQ_API_KEY),
  });
}
