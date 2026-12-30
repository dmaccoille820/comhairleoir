import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { nextdoorDraftWarnings } from "@/lib/irish-form";

const Schema = z.object({
  title: z.string().min(2).max(160),
  platform: z.enum(["nextdoor", "facebook", "x"]),
  draftText: z.string().min(2).max(4000),
  ownerName: z.string().max(120).optional(),
});

export async function POST(req: Request) {
  const parsed = Schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Bailíochtú teipthe" }, { status: 400 });
  }

  const warnings =
    parsed.data.platform === "nextdoor"
      ? nextdoorDraftWarnings(parsed.data.draftText)
      : [];

  const post = await db.socialPost.create({
    data: {
      title: parsed.data.title,
      platform: parsed.data.platform,
      draftText: parsed.data.draftText,
      ownerName: parsed.data.ownerName ?? "",
      stage: "dreacht_reidh",
      notes: warnings.length ? warnings.join(" ") : null,
    },
  });

  return NextResponse.json({ id: post.id, warnings });
}
