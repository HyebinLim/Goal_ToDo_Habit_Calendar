import { connection } from "next/server";

/** The deployment now live (its commit), for the open app to notice it is out of date. */
export async function GET() {
  await connection();
  return Response.json({ build: process.env.VERCEL_GIT_COMMIT_SHA ?? "dev" }, { headers: { "Cache-Control": "no-store" } });
}
