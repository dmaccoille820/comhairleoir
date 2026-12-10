import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { reconcilePendingGitHubItems } from "@/lib/campaigns/sraidainm-sync";

function isAuthorized(request: Request): boolean {
  const expectedSecret = process.env.GITHUB_SYNC_SECRET;
  if (!expectedSecret) return false;

  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;

  const provided = authHeader.slice("Bearer ".length).trim();
  const a = Buffer.from(provided);
  const b = Buffer.from(expectedSecret);

  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * POST /api/github/sync
 * Called by GitHub Actions (scheduled or manual dispatch) to reconcile any
 * threshold-met streets or new casework items into the GitHub Project v2 board.
 */
export async function POST(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const summary = await reconcilePendingGitHubItems();
    return NextResponse.json({ ok: true, summary });
  } catch (error) {
    console.error("[POST /api/github/sync]", error);
    return NextResponse.json(
      { error: "GitHub reconciliation failed" },
      { status: 500 }
    );
  }
}
