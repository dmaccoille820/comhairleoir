import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function GroupsPage() {
  const groups = await db.communityGroup.findMany({
    include: { dea: true },
    orderBy: { name: "asc" },
  });

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-bold text-slate-900">Grúpaí</h1>
      <p className="mt-1 text-sm text-slate-600">
        Groups. Airport DEA Layer 1 contacts. Public email and phone only.
        Synthetic rows until the spreadsheet seed is signed off.
      </p>

      <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2">Ainm</th>
              <th className="px-4 py-2">Tonn / stádas</th>
              <th className="px-4 py-2">Teagmháil phoiblí</th>
              <th className="px-4 py-2">Bealach maoinithe</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {groups.length === 0 ? (
              <tr>
                <td className="px-4 py-6 text-slate-500" colSpan={4}>
                  Níl grúpaí sílte fós - run prisma/seed-layer1.ts
                </td>
              </tr>
            ) : (
              groups.map((group) => (
                <tr key={group.id}>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-900">{group.name}</div>
                    <div className="text-xs text-slate-500">
                      {group.dea.name}
                      {group.ward ? ` - ${group.ward}` : ""}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">
                    {group.outreachWave ?? "-"} / {group.outreachStatus}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">
                    {group.publicEmail ?? "-"}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">
                    {group.fundingRoute ?? "-"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
