import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";

// Zod schema covering both existing street selection and new map pin creation
const SupportSubmissionSchema = z
  .object({
    streetId: z.string().cuid().optional(),
    nameEn: z.string().min(2, "Tá ainm na sráide riachtanach").max(120).optional(),
    nameGa: z.string().max(120).optional().nullable(),
    deaWard: z.string().max(120).optional(),
    councilArea: z.string().max(120).optional(),
    latitude: z.number().min(53.9).max(55.4).optional(),
    longitude: z.number().min(-8.2).max(-5.3).optional(),

    proposedNameGa: z.string().max(120).optional().nullable(),
    signageType: z.enum(["DUAL_LANGUAGE", "IRISH_ONLY"]).default("DUAL_LANGUAGE"),

    // Private UK GDPR Resident Details
    fullName: z.string().min(2, "Tá d'ainm iomlán riachtanach").max(120),
    email: z.string().email("Seoladh ríomhphoist neamhbhailí"),
    phone: z.string().max(30).optional().nullable(),
    houseNumber: z.string().max(30).optional().nullable(),
    addressLine: z.string().min(3, "Tá do sheoladh riachtanach").max(200),
    postcode: z
      .string()
      .min(5, "Cód poist neamhbhailí")
      .max(10)
      .transform((val) => val.replace(/\s+/g, "").toUpperCase()),
    privateNote: z.string().max(500).optional().nullable(),
    gdprConsent: z.literal(true, {
      message: "Caithfidh tú toiliú le rialacha GDPR",
    }),
  })
  .refine(
    (data) =>
      Boolean(data.streetId) ||
      Boolean(data.nameEn && data.latitude !== undefined && data.longitude !== undefined),
    {
      message: "Roghnaigh sráid nó marcáil suíomh nua ar an léarscáil.",
      path: ["streetId"],
    }
  );

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = SupportSubmissionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Bailíochtú teipthe",
          issues: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const input = parsed.data;

    // 1. Look up Postcode in ONSPD table to auto-detect DEA & Council
    const postcodeInfo = await db.postcodeLookup.findUnique({
      where: { postcode: input.postcode },
    });

    const resolvedCouncil =
      input.councilArea || postcodeInfo?.councilArea || "Antrim and Newtownabbey";
    const resolvedDea =
      input.deaWard || postcodeInfo?.deaWard || "Antrim and Newtownabbey";

    // 2. Ensure default campaign exists
    const campaign = await db.campaign.upsert({
      where: { slug: "sraidainm" },
      update: {},
      create: {
        slug: "sraidainm",
        title: "Bilingual Street Signage",
        titleGa: "Feachtas Sráidainmneacha Dátheangacha",
        description: "Resident-led applications for dual-language street signs.",
        type: "STREET_SIGNAGE",
        status: "ACTIVE",
        githubLabel: "sraidainm",
      },
    });

    // 3. Resolve or create the Street record
    let streetId = input.streetId;

    if (!streetId) {
      // Find matching CouncilPolicy (fallback to Antrim & Newtownabbey)
      const policy =
        (await db.councilPolicy.findUnique({
          where: { councilArea: resolvedCouncil },
        })) ??
        (await db.councilPolicy.upsert({
          where: { councilArea: "Antrim and Newtownabbey" },
          update: {},
          create: {
            councilArea: "Antrim and Newtownabbey",
            petitionPercent: 0.3334,
            canvassPercent: 0.6667,
            countNonResponsesAs: "NO",
            basis: "ELECTORAL_REGISTER",
            monthlyQuota: 3,
          },
        }));

      const newStreet = await db.street.upsert({
        where: {
          campaignId_nameEn_councilPolicyId: {
            campaignId: campaign.id,
            nameEn: input.nameEn!.trim(),
            councilPolicyId: policy.id,
          },
        },
        update: {},
        create: {
          campaignId: campaign.id,
          councilPolicyId: policy.id,
          nameEn: input.nameEn!.trim(),
          nameGa: input.nameGa?.trim() || null,
          deaWards: resolvedDea,
          councilArea: policy.councilArea,
          postcodePrefix: input.postcode.slice(0, 4),
          latitude: input.latitude!,
          longitude: input.longitude!,
          translationStatus: input.nameGa ? "AI_SUGGESTED" : "UNVERIFIED",
          irishFormStatus: "candidate",
          irishFormSource: input.nameGa ? "heuristic" : null,
        },
      });

      streetId = newStreet.id;
    }

    // 4. Link PostcodeLookup -> Street if not already linked
    if (postcodeInfo && !postcodeInfo.streetId) {
      await db.postcodeLookup.update({
        where: { id: postcodeInfo.id },
        data: {
          streetId,
          streetNameEn: postcodeInfo.streetNameEn || input.nameEn || undefined,
        },
      });
    }

    // 5. Upsert Constituent (GDPR-isolated) with 12-month review retention
    const retentionUntil = new Date();
    retentionUntil.setFullYear(retentionUntil.getFullYear() + 1);

    const constituent = await db.constituent.upsert({
      where: { email: input.email.toLowerCase().trim() },
      update: {
        fullName: input.fullName.trim(),
        phone: input.phone?.trim() || undefined,
        houseNumber: input.houseNumber?.trim() || undefined,
        addressLine: input.addressLine.trim(),
        postcode: input.postcode,
        deaWard: resolvedDea,
        gdprConsent: true,
        consentGivenAt: new Date(),
        retentionUntil,
      },
      create: {
        fullName: input.fullName.trim(),
        email: input.email.toLowerCase().trim(),
        phone: input.phone?.trim() || null,
        houseNumber: input.houseNumber?.trim() || null,
        addressLine: input.addressLine.trim(),
        postcode: input.postcode,
        deaWard: resolvedDea,
        gdprConsent: true,
        consentGivenAt: new Date(),
        retentionUntil,
      },
    });

    // 6. Create StreetSupport record (blocks duplicate submissions per resident/street)
    try {
      await db.streetSupport.create({
        data: {
          streetId,
          constituentId: constituent.id,
          proposedNameGa: input.proposedNameGa?.trim() || null,
          signageType: input.signageType,
          privateNote: input.privateNote?.trim() || null,
          verificationStatus: constituent.isRegistered ? "VERIFIED_ELECTOR" : "PENDING",
        },
      });
    } catch (err: unknown) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? (err as { code?: unknown }).code
          : undefined;
      if (code === "P2002") {
        return NextResponse.json(
          { error: "Tá do thacaíocht cláraithe cheana féin don tsráid seo." },
          { status: 409 }
        );
      }
      throw err;
    }

    // 7. Increment rawSupportCount (and verifiedCount if constituent is already register-verified)
    const updatedStreet = await db.street.update({
      where: { id: streetId },
      data: {
        rawSupportCount: { increment: 1 },
        ...(constituent.isRegistered ? { verifiedCount: { increment: 1 } } : {}),
      },
      include: { councilPolicy: true },
    });

    // 8. Evaluate dynamic CouncilPolicy threshold
    const totalEligible =
      updatedStreet.registeredVoters + updatedStreet.commercialOccupiers;
    const requiredSignatures =
      totalEligible > 0
        ? Math.max(1, Math.ceil(totalEligible * updatedStreet.councilPolicy.petitionPercent))
        : 10;

    const thresholdReached = updatedStreet.verifiedCount >= requiredSignatures;
    const githubSynced = Boolean(updatedStreet.githubIssueNumber);

    if (thresholdReached && !updatedStreet.thresholdReachedAt) {
      await db.street.update({
        where: { id: updatedStreet.id },
        data: {
          stage: "THRESHOLD_MET",
          thresholdReachedAt: new Date(),
        },
      });
    }

    return NextResponse.json({
      message: "Go raibh maith agat! Tá do thacaíocht cláraithe.",
      street: {
        nameEn: updatedStreet.nameEn,
        nameGa: updatedStreet.nameGa,
        rawSupportCount: updatedStreet.rawSupportCount,
        verifiedCount: updatedStreet.verifiedCount,
        threshold: requiredSignatures,
        thresholdReached,
        githubSynced,
      },
    });
  } catch (error) {
    console.error("Error in POST /api/campaigns/sraidainm/support:", error);
    return NextResponse.json(
      { error: "Earráid inmheánach freastalaí." },
      { status: 500 }
    );
  }
}

