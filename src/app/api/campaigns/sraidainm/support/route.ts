import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { sraidainmSupportSchema } from "@/lib/validation/sraidainm";
import { syncStreetThresholdToGitHub } from "@/lib/campaigns/sraidainm-sync";

/**
 * POST /api/campaigns/sraidainm/support
 * Records a resident's GDPR-consented support for bilingual street signage.
 * Triggers GitHub Issue + Project creation once the street reaches the campaign threshold.
 */
export async function POST(request: Request) {
  try {
    const rawBody: unknown = await request.json();
    const parsed = sraidainmSupportSchema.safeParse(rawBody);

    if (!parsed.success) {
      const fieldErrors = parsed.error.flatten().fieldErrors;
      console.warn("[POST /api/campaigns/sraidainm/support] Validation failed:", fieldErrors);
      return NextResponse.json(
        {
          error: "Bailíochtú teipthe ar na sonraí.",
          issues: fieldErrors,
        },
        { status: 400 }
      );
    }

    const input = parsed.data;

    const campaign = await prisma.campaign.upsert({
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

    // Execute constituent upsert + street lookup/create + support insert atomically
    const outcome = await prisma.$transaction(async (tx) => {
      // 1. Upsert Constituent with explicit GDPR consent timestamp and 2-year retention window
      const retentionUntil = new Date();
      retentionUntil.setFullYear(retentionUntil.getFullYear() + 2);

      const constituent = await tx.constituent.upsert({
        where: { email: input.email },
        update: {
          fullName: input.fullName,
          phone: input.phone || null,
          addressLine: input.addressLine,
          postcode: input.postcode,
          deaWard: input.deaWard ?? undefined,
          gdprConsent: true,
          consentGivenAt: new Date(),
          retentionUntil,
          anonymizedAt: null,
        },
        create: {
          fullName: input.fullName,
          email: input.email,
          phone: input.phone || null,
          addressLine: input.addressLine,
          postcode: input.postcode,
          deaWard: input.deaWard ?? null,
          gdprConsent: true,
          consentGivenAt: new Date(),
          retentionUntil,
        },
      });

      // 2. Resolve target Street (existing by ID or upsert by name + ward)
      let street = input.streetId
        ? await tx.street.findUnique({ where: { id: input.streetId } })
        : null;

      if (!street) {
        if (!input.nameEn || !input.deaWard || input.latitude === undefined || input.longitude === undefined) {
          throw new Error("STREET_DETAILS_REQUIRED");
        }

        const derivedPrefix =
          input.postcodePrefix || input.postcode.split(" ")[0] || null;

        street = await tx.street.upsert({
          where: {
            campaignId_nameEn_deaWard: {
              campaignId: campaign.id,
              nameEn: input.nameEn,
              deaWard: input.deaWard,
            },
          },
          update: {
            nameGa: input.nameGa || undefined,
          },
          create: {
            campaignId: campaign.id,
            nameEn: input.nameEn,
            nameGa: input.nameGa || null,
            deaWard: input.deaWard,
            councilArea: input.councilArea,
            postcodePrefix: derivedPrefix,
            latitude: input.latitude,
            longitude: input.longitude,
          },
        });
      }

      // 3. Check for duplicate support from the same constituent on this street
      const existingSupport = await tx.streetSupport.findUnique({
        where: {
          streetId_constituentId: {
            streetId: street.id,
            constituentId: constituent.id,
          },
        },
      });

      if (existingSupport) {
        return { duplicate: true as const, street };
      }

      // 4. Record support and increment public aggregate count
      await tx.streetSupport.create({
        data: {
          streetId: street.id,
          constituentId: constituent.id,
          proposedNameGa: input.proposedNameGa || input.nameGa || null,
          signageType: input.signageType,
          privateNote: input.privateNote || null,
        },
      });

      const nextCount = street.supportCount + 1;
      const reachedNow = nextCount >= campaign.threshold && !street.thresholdReachedAt;

      const updatedStreet = await tx.street.update({
        where: { id: street.id },
        data: {
          supportCount: nextCount,
          thresholdReachedAt: reachedNow ? new Date() : street.thresholdReachedAt,
        },
      });

      return { duplicate: false as const, street: updatedStreet };
    });

    if (outcome.duplicate) {
      return NextResponse.json(
        {
          error:
            "Tá do thacaíocht cláraithe cheana féin don tsráid seo. Go raibh maith agat!",
        },
        { status: 409 }
      );
    }

    // 5. Trigger GitHub Projects v2 automation if threshold is reached and GitHub token is configured
    let githubSynced = false;
    let githubIssueNumber = outcome.street.githubIssueNumber;

    if (
      outcome.street.supportCount >= campaign.threshold &&
      outcome.street.githubIssueNumber === null &&
      process.env.GITHUB_TOKEN
    ) {
      try {
        const syncResult = await syncStreetThresholdToGitHub(outcome.street.id);
        if (
          !syncResult.skipped &&
          "issueNumber" in syncResult &&
          typeof syncResult.issueNumber === "number"
        ) {
          githubSynced = true;
          githubIssueNumber = syncResult.issueNumber;
        }
      } catch (syncError) {
        // Do not fail the resident's submission if GitHub API is temporarily unreachable;
        // the GitHub Actions reconciliation workflow will retry automatically.
        console.error("[GitHub Sync Deferred]", syncError);
      }
    }

    return NextResponse.json(
      {
        message: "Go raibh maith agat! Tá do thacaíocht cláraithe go slán.",
        street: {
          id: outcome.street.id,
          nameEn: outcome.street.nameEn,
          nameGa: outcome.street.nameGa,
          deaWard: outcome.street.deaWard,
          supportCount: outcome.street.supportCount,
          threshold: campaign.threshold,
          thresholdReached: outcome.street.supportCount >= campaign.threshold,
          githubSynced,
          githubIssueNumber,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/campaigns/sraidainm/support]", error);
    return NextResponse.json(
      { error: "Tharla earráid agus do thacaíocht á próiseáil." },
      { status: 500 }
    );
  }
}
