import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function FundingPage() {
  const [funds, deadlines] = await Promise.all([
    db.fundingOpportunity.findMany({
      orderBy: { closesAt: "asc" },
    }),
    db.deadline.findMany({
      where: { done: false },
      orderBy: { dueAt: "asc" },
      include: { funding: true },
    }),
  ]);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-bold text-slate-900">Maoiniú</h1>
      <p className="mt-1 text-sm text-slate-600">
        Funding. Opportunities first by closing date. Councillors copy drafts
        out of the app - nothing is sent from here.
      </p>

      <section className="mt-6">
        <h2 className="text-sm font-semibold text-slate-800">Deiseanna</h2>
        <ul className="mt-3 space-y-3">
          {funds.length === 0 && (
            <li className="text-sm text-slate-500">Níl deiseanna sílte fós.</li>
          )}
          {funds.map((fund) => (
            <li
              key={fund.id}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="font-medium text-slate-900">{fund.title}</div>
              <div className="text-xs text-slate-500">
                {fund.funder}
                {fund.closesAt
                  ? ` - dúnann ${fund.closesAt.toISOString().slice(0, 10)}`
                  : ""}
              </div>
              {fund.eligibility && (
                <p className="mt-2 text-sm text-slate-600">{fund.eligibility}</p>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8">
        <h2 className="text-sm font-semibold text-slate-800">Spriocdhátaí</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {deadlines.length === 0 && (
            <li className="text-slate-500">Níl spriocdhátaí oscailte.</li>
          )}
          {deadlines.map((item) => (
            <li key={item.id} className="rounded-lg border border-slate-200 bg-white px-4 py-3">
              <span className="font-medium">{item.title}</span>
              <span className="ml-2 text-xs text-slate-500">
                {item.dueAt.toISOString().slice(0, 10)}
                {item.funding ? ` - ${item.funding.title}` : ""}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
