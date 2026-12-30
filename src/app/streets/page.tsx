import { db } from "@/lib/db";
import { irishFormLabel } from "@/lib/irish-form";

export const dynamic = "force-dynamic";

function badgeClass(status: string) {
  if (status === "verified") return "bg-emerald-100 text-emerald-800";
  if (status === "sourced") return "bg-sky-100 text-sky-800";
  return "bg-amber-100 text-amber-900";
}

export default async function StreetsPage() {
  const streets = await db.street.findMany({
    orderBy: [{ irishFormStatus: "asc" }, { nameEn: "asc" }],
    take: 400,
    select: {
      id: true,
      nameEn: true,
      nameGa: true,
      deaWards: true,
      irishFormStatus: true,
      irishFormSource: true,
      etymologyNote: true,
      councilStage: true,
    },
  });

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-bold text-slate-900">Sráideanna</h1>
      <p className="mt-1 text-sm text-slate-600">
        Streets. Irish forms with source and council stage. Candidate forms are
        labelled iarrthóir and are never treated as verified.
      </p>

      <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2">Béarla / Gaeilge</th>
              <th className="px-4 py-2">DEA</th>
              <th className="px-4 py-2">Stádas foirme</th>
              <th className="px-4 py-2">Foinse</th>
              <th className="px-4 py-2">Céim na comhairle</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {streets.map((street) => {
              const label = irishFormLabel(street.irishFormStatus);
              const showGaAsCandidate = label.status === "candidate";
              return (
                <tr key={street.id}>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-900">{street.nameEn}</div>
                    {street.nameGa && (
                      <div className="text-xs text-slate-600">
                        {street.nameGa}
                        {showGaAsCandidate && (
                          <span className="ml-1 text-amber-800">(iarrthóir)</span>
                        )}
                      </div>
                    )}
                    {street.etymologyNote && (
                      <div className="mt-1 max-w-md text-xs text-slate-400">
                        {street.etymologyNote}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{street.deaWards}</td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${badgeClass(label.status)}`}
                    >
                      {label.ga} / {label.en}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">
                    {street.irishFormSource ?? "-"}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">
                    {street.councilStage}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </main>
  );
}
