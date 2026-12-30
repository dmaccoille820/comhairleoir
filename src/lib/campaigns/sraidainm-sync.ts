import { db } from "@/lib/db";
import { createGitHubIssueAndAddToProject } from "@/lib/github/projects";

function getRequiredSignatures(street: {
  registeredVoters: number;
  commercialOccupiers: number;
  councilPolicy: { petitionPercent: number };
}): number {
  const totalEligible = street.registeredVoters + street.commercialOccupiers;
  return totalEligible > 0
    ? Math.max(1, Math.ceil(totalEligible * street.councilPolicy.petitionPercent))
    : 10;
}

/**
 * Syncs a street that has met its campaign threshold to GitHub Issues + Projects v2.
 * Idempotent: skips if the street already has a linked githubIssueNumber.
 * Strictly GDPR-safe: never queries or transmits Constituent PII.
 */
export async function syncStreetThresholdToGitHub(streetId: string) {
  const street = await db.street.findUnique({
    where: { id: streetId },
    include: { campaign: true, councilPolicy: true },
  });

  if (!street) {
    throw new Error(`Street ${streetId} not found.`);
  }

  if (street.githubIssueNumber !== null) {
    return { skipped: true, reason: "already_synced", issueNumber: street.githubIssueNumber };
  }

  const requiredSignatures = getRequiredSignatures(street);

  if (street.verifiedCount < requiredSignatures) {
    return { skipped: true, reason: "below_threshold" };
  }

  const bilingualTitle = street.nameGa
    ? `${street.nameEn} / ${street.nameGa}`
    : street.nameEn;

  const title = `[Sráidainm] Tairseach sroichte: ${bilingualTitle} (${street.deaWards})`;

  const osmUrl = `https://www.openstreetmap.org/?mlat=${street.latitude}&mlon=${street.longitude}#map=17/${street.latitude}/${street.longitude}`;

  const body = [
    `## Feachtas: ${street.campaign.titleGa} (${street.campaign.title})`,
    "",
    `Tá an tairseach tacaíochta (**${requiredSignatures}**) sroichte don tsráid seo.`,
    "",
    "### Sonraí na Sráide (Gan Sonraí Pearsanta / GDPR-Safe)",
    `- **Ainm Oifigiúil (EN):** ${street.nameEn}`,
    `- **Ainm Molta (GA):** ${street.nameGa ?? "Le deimhniú"}`,
    `- **Toghlimistéar (DEA/Ward):** ${street.deaWards}`,
    `- **Comhairle:** ${street.councilArea}`,
    street.postcodePrefix ? `- **Réimír Phoist:** ${street.postcodePrefix}` : null,
    `- **Líon Tacaíochtaí Fíoraithe:** ${street.verifiedCount} / ${requiredSignatures}`,
    `- **Suíomh ar an Léarscáil:** [OpenStreetMap](${osmUrl})`,
    "",
    "### Na Chéad Chéimeanna Eile",
    "- [ ] Deimhnigh an litriú Gaeilge leis an Oifigeach Gaeilge / PlacenamesNI",
    "- [ ] Seiceáil polasaí na Comhairle don tsráid seo",
    "- [ ] Cuir tús le hiarratas foirmiúil um chomharthaíocht dhátheangach",
    "",
    `> *Tagairt inmheánach: \`${street.id}\` - Tá sonraí pearsanta na dtoghthóirí stóráilte go príobháideach sa bhunachar sonraí áitiúil amháin.*`,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const result = await createGitHubIssueAndAddToProject({
      title,
      body,
      labelNames: [street.campaign.githubLabel, "sraidainm"],
      customFields: {
        workType: "Feachtas",
        campaign: street.campaign.titleGa,
        status: "Nua",
        priority: "Ard",
      },
    });

    await db.$transaction([
      db.street.update({
        where: { id: street.id },
        data: {
          githubIssueNumber: result.issueNumber,
          githubIssueUrl: result.issueUrl,
          githubProjectItemId: result.projectItemId,
          thresholdReachedAt: street.thresholdReachedAt ?? new Date(),
        },
      }),
      db.gitHubSyncLog.create({
        data: {
          entityType: "STREET",
          entityId: street.id,
          action: "CREATE_ISSUE",
          status: "SUCCESS",
          githubIssueNumber: result.issueNumber,
          githubProjectItemId: result.projectItemId,
        },
      }),
    ]);

    return { skipped: false, ...result };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown GitHub sync error";
    await db.gitHubSyncLog.create({
      data: {
        entityType: "STREET",
        entityId: street.id,
        action: "CREATE_ISSUE",
        status: "FAILED",
        errorMessage: message,
      },
    });
    throw error;
  }
}

/**
 * Syncs an individual Councillor Casework item to GitHub Issues + Projects v2.
 * Uses only the anonymized referenceCode and non-PII publicSummary.
 */
export async function syncCaseworkToGitHub(caseworkId: string) {
  const item = await db.casework.findUnique({
    where: { id: caseworkId },
  });

  if (!item) {
    throw new Error(`Casework ${caseworkId} not found.`);
  }

  if (item.githubIssueNumber !== null) {
    return { skipped: true, reason: "already_synced", issueNumber: item.githubIssueNumber };
  }

  const priorityMap: Record<string, "Íseal" | "Meánach" | "Ard" | "Práinneach"> = {
    LOW: "Íseal",
    MEDIUM: "Meánach",
    HIGH: "Ard",
    URGENT: "Práinneach",
  };

  const title = `[${item.referenceCode}] ${item.title} (${item.deaWard})`;
  const body = [
    `## Cás Comhairleora: \`${item.referenceCode}\``,
    "",
    `- **Catagóir:** ${item.category}`,
    `- **Toghlimistéar (DEA):** ${item.deaWard}`,
    `- **Tosaíocht:** ${priorityMap[item.priority] ?? "Meánach"}`,
    item.dueDate ? `- **Spriocdháta:** ${item.dueDate.toISOString().slice(0, 10)}` : null,
    "",
    "### Achoimre Phoiblí (Gan Sonraí Pearsanta)",
    item.publicSummary,
    "",
    "> *Tá sonraí teagmhála an toghthóra agus nótaí rúnda coinnithe go príobháideach sa bhunachar sonraí áitiúil faoi rialacha GDPR.*",
  ]
    .filter(Boolean)
    .join("\n");

  const result = await createGitHubIssueAndAddToProject({
    title,
    body,
    labelNames: ["casework", item.category.toLowerCase()],
    customFields: {
      workType: "Obair Cháis",
      campaign: "Cásanna Áitiúla",
      status: "Nua",
      priority: priorityMap[item.priority] ?? "Meánach",
    },
  });

  await db.$transaction([
    db.casework.update({
      where: { id: item.id },
      data: {
        githubIssueNumber: result.issueNumber,
        githubIssueUrl: result.issueUrl,
        githubProjectItemId: result.projectItemId,
      },
    }),
    db.gitHubSyncLog.create({
      data: {
        entityType: "CASEWORK",
        entityId: item.id,
        action: "CREATE_ISSUE",
        status: "SUCCESS",
        githubIssueNumber: result.issueNumber,
        githubProjectItemId: result.projectItemId,
      },
    }),
  ]);

  return { skipped: false, ...result };
}

/**
 * Batch reconciliation function intended for GitHub Actions cron or manual retry:
 * finds all streets above threshold and all new casework items lacking a GitHub issue.
 */
export async function reconcilePendingGitHubItems() {
  const activeCampaigns = await db.campaign.findMany({
    where: { status: "ACTIVE" },
    include: {
      streets: {
        where: { githubIssueNumber: null },
        include: { councilPolicy: true },
      },
    },
  });

  const pendingStreets = activeCampaigns.flatMap((campaign) =>
    campaign.streets.filter(
      (street) => street.verifiedCount >= getRequiredSignatures(street)
    )
  );

  const pendingCaseworks = await db.casework.findMany({
    where: {
      githubIssueNumber: null,
      status: { in: ["NEW", "IN_PROGRESS"] },
    },
  });

  const summary = {
    streetsSynced: 0,
    caseworksSynced: 0,
    errors: [] as Array<{ entityType: string; entityId: string; error: string }>,
  };

  for (const street of pendingStreets) {
    try {
      const res = await syncStreetThresholdToGitHub(street.id);
      if (!res.skipped) summary.streetsSynced += 1;
    } catch (err) {
      summary.errors.push({
        entityType: "STREET",
        entityId: street.id,
        error: err instanceof Error ? err.message : "Unknown error",
      });
    }
  }

  for (const item of pendingCaseworks) {
    try {
      const res = await syncCaseworkToGitHub(item.id);
      if (!res.skipped) summary.caseworksSynced += 1;
    } catch (err) {
      summary.errors.push({
        entityType: "CASEWORK",
        entityId: item.id,
        error: err instanceof Error ? err.message : "Unknown error",
      });
    }
  }

  return summary;
}
