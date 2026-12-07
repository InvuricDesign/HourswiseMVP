import { NextResponse } from "next/server";
import { jobRunner } from "@/server/container";
import { serverEnv } from "@/server/env";

/**
 * Runs scheduled jobs. Called every few minutes by the scheduler (Vercel Cron in production,
 * a timer in local development). Protected by JOBS_SECRET.
 */
export const dynamic = "force-dynamic";

async function handle(request: Request) {
    const secret = serverEnv.jobsSecret;
    const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
    if (!secret || given !== secret) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
    const reports = await jobRunner().runAll();
    return NextResponse.json({ ranAt: new Date().toISOString(), reports });
}

export const GET = handle;
export const POST = handle;
