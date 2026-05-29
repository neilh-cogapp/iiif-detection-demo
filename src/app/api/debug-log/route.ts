import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

// Dev-only debug sink: appends posted JSON payloads to debug.log at the repo root.
// Disabled in production to avoid an unbounded write endpoint.
export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ ok: false, error: "disabled in production" }, { status: 403 });
  }
  if (process.env.NEXT_PUBLIC_DEBUG_LOG !== "1") {
    return NextResponse.json({ ok: false, error: "debug log disabled" }, { status: 403 });
  }

  const payload = await request.json();
  const logPath = path.resolve(process.cwd(), "../../debug.log");
  const entry = `${new Date().toISOString()} ${JSON.stringify(payload)}\n`;

  await mkdir(path.dirname(logPath), { recursive: true });
  await appendFile(logPath, entry, "utf8");

  return NextResponse.json({ ok: true, logPath });
}
