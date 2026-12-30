import { NextResponse } from "next/server";
import { db } from "@/lib/db";

/**
 * Ensures the default "sraidainm" campaign record exists so local development
 * works out of the box.
 */
async function ensureSraidainmCampaign() {
  return db.campaign.upsert({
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

    const streets = await db.street.findMany({
      where: { campaign: { slug: "sraidainm" } },
      include: { councilPolicy: true },
      orderBy: [{ verifiedCount: "desc" }, { rawSupportCount: "desc" }],
    });
    const formattedStreets = streets.map((s) => {
      const totalEligible = s.registeredVoters + s.commercialOccupiers;
      // Use CouncilPolicy percentage if Electoral Register count is loaded; fallback to 10 if 0
      const requiredSignatures =
        totalEligible > 0
          ? Math.max(1, Math.ceil(totalEligible * s.councilPolicy.petitionPercent))
          : 10;

      return {
        id: s.id,
        nameEn: s.nameEn,
        nameGa: s.nameGa,
        etymologyNote: s.etymologyNote,
        translationStatus: s.translationStatus,
        irishFormStatus: s.irishFormStatus,
        irishFormSource: s.irishFormSource,
        deaWards: s.deaWards,
        councilArea: s.councilArea,
        postcodePrefix: s.postcodePrefix,
        latitude: s.latitude,
        longitude: s.longitude,
        geometryJson: s.geometryJson,
        registeredVoters: s.registeredVoters,
        rawSupportCount: s.rawSupportCount,
        verifiedCount: s.verifiedCount,
        requiredSignatures,
        hasRegisterData: totalEligible > 0,
        thresholdReachedAt: s.thresholdReachedAt,
        githubIssueNumber: s.githubIssueNumber,
        githubIssueUrl: s.githubIssueUrl,
      };
    });

    return NextResponse.json({
      campaign: {
        id: campaign.id,
        slug: campaign.slug,
        title: campaign.title,
        titleGa: campaign.titleGa,
        threshold: 10,
      },
      streets: formattedStreets,
    });
  } catch (error) {
    console.error("[GET /api/campaigns/sraidainm/streets]", error);
    return NextResponse.json(
      { error: "Níorbh fhéidir sonraí na sráideanna a lódáil." },
      { status: 500 }
    );
  }
}
