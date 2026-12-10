import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

/**
 * Ensures the default "sraidainm" campaign record exists so local development
 * works out of the box on a fresh SQLite database.
 */
async function ensureSraidainmCampaign() {
  return prisma.campaign.upsert({
    where: { slug: "sraidainm" },
    update: {},
    create: {
      slug: "sraidainm",
      title: "Bilingual Street Signage",
      titleGa: "Feachtas Sráidainm",
      description:
        "Roghnaigh do shráid ar an léarscáil chun tacaíocht a chlárú do chomharthaí sráide dátheangacha.",
      type: "STREET_SIGNAGE",
      status: "ACTIVE",
      threshold: 10,
      githubLabel: "feachtas",
    },
  });
}

/**
 * GET /api/campaigns/sraidainm/streets
 * Returns public, GDPR-safe street aggregations (no Constituent PII is queried or returned).
 */
export async function GET() {
  try {
    const campaign = await ensureSraidainmCampaign();

    const streets = await prisma.street.findMany({
      where: { campaignId: campaign.id },
      orderBy: [{ supportCount: "desc" }, { nameEn: "asc" }],
      select: {
        id: true,
        nameEn: true,
        nameGa: true,
        deaWard: true,
        councilArea: true,
        postcodePrefix: true,
        latitude: true,
        longitude: true,
        supportCount: true,
        thresholdReachedAt: true,
        githubIssueNumber: true,
        githubIssueUrl: true,
      },
    });

    return NextResponse.json({
      campaign: {
        id: campaign.id,
        slug: campaign.slug,
        title: campaign.title,
        titleGa: campaign.titleGa,
        threshold: campaign.threshold,
      },
      streets,
    });
  } catch (error) {
    console.error("[GET /api/campaigns/sraidainm/streets]", error);
    return NextResponse.json(
      { error: "Níorbh fhéidir sonraí na sráideanna a lódáil." },
      { status: 500 }
    );
  }
}
