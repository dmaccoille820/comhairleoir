import Link from "next/link";
import { db } from "@/lib/db";
import { connection } from "next/server";


export default async function HomePage() {
  await connection();
  const now = new Date();
  const in30 = new Date(now);
  in30.setDate(in30.getDate() + 30);

  const [
    streetCounts,
    groupCount,
    deadlineCount,
    pendingPosts,
    jointAwaiting,
  ] = await Promise.all([
    db.street.groupBy({
      by: ["irishFormStatus"],
      _count: { _all: true },
    }),
    db.communityGroup.count(),
    db.deadline.count({
      where: { done: false, dueAt: { lte: in30 } },
    }),
    db.socialPost.count({
      where: { stage: "ag_fanacht_ar_fhaomhadh" },
    }),
    db.jointDraft.count({
      where: { status: "awaiting_approval" },
    }),
  ]);

  const statusMap = Object.fromEntries(
    streetCounts.map((row) => [row.irishFormStatus, row._count._all])
  );

  const cards = [
    {
      href: "/streets",
      ga: "Sráideanna",
      en: "Irish forms: candidate, sourced, verified. Candidates are never shown as verified.",
      stat: `${statusMap.candidate ?? 0} iarrthóir / ${statusMap.sourced ?? 0} foinse / ${statusMap.verified ?? 0} fíoraithe`,
    },
    {
      href: "/groups",
      ga: "Grúpaí Airport",
      en: "Shared Layer 1 groups, wave and outreach status.",
      stat: `${groupCount} grúpa`,
    },
    {
      href: "/funding",
      ga: "Maoiniú agus spriocdhátaí",
      en: "Opportunities and deadlines in the next 30 days.",
      stat: `${deadlineCount} spriocdháta`,
    },
    {
      href: "/posts",
      ga: "Poist shóisialta",
      en: "Planner only. Nothing is posted from the app.",
      stat: `${pendingPosts} ag fanacht ar fhaomhadh`,
    },
    {
      href: "/joint",
      ga: "Dréachtaí comhpháirteacha",
      en: "Send-ready only when every named approver has signed the current version.",
      stat: `${jointAwaiting} ag fanacht`,
    },
    {
      href: "/campaigns/sraidainm",
      ga: "Feachtas Sráidainm",
      en: "Map and aggregated support counts. No casework PII on this route.",
      stat: "Léarscáil phoiblí",
    },
  ];

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
        Oifig an Chomhairleora
      </p>
      <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">
        Taisclár - Airport DEA
      </h1>
      <p className="mt-2 max-w-2xl text-sm text-slate-600">
        Dashboard. Shared Layer 1 reference data for both councillors. Casework
        silos are designed in the schema and are not exposed on a public route.
        Synthetic seed only until DPIA sign-off.
      </p>

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <Link
            key={card.href}
            href={card.href}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-400"
          >
            <div className="text-sm font-semibold text-slate-900">{card.ga}</div>
            <p className="mt-1 text-xs text-slate-600">{card.en}</p>
            <p className="mt-3 text-xs font-medium text-emerald-800">{card.stat}</p>
          </Link>
        ))}
      </div>
    </main>
  );
}
