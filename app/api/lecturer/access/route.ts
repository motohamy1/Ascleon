import { NextResponse } from "next/server";
import { getLecturerAccess } from "@/lib/lecturer/feature-gate";

export const dynamic = "force-dynamic";

export async function GET() {
  const access = await getLecturerAccess();
  return NextResponse.json(access, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
