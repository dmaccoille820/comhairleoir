import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function JointDraftsPage() {
  const drafts = await db.jointDraft.findMany({
    include: { approvals: { include: { councillor: true } } },
    orderBy: { updatedAt: "desc" },
  });

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-bold text-slate-900">Dréachtaí comhpháirteacha</h1>
      <p className="mt-1 text-sm text-slate-600">
        Joint drafts. Send-ready only when every named approver has approved the
        current version. Editing must reset approvals. Copy and paste to send
        from council email - the app does not send.
      </p>

      <ul className="mt-6 space-y-3">
        {drafts.length === 0 && (
          <li className="text-sm text-slate-500">Níl dréachtaí comhpháirteacha fós.</li>
        )}
        {drafts.map((draft) => {
          const named = draft.approvals.length;
          const approved = draft.approvals.filter((row) => row.approvedAt).length;
          const sendReady = named > 0 && approved === named;
          return (
            <li
              key={draft.id}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="font-medium text-slate-900">{draft.title}</div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
                {draft.body}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                {sendReady
                  ? "Réidh le cur - every named approver has signed this version"
                  : `Faomhadh ${approved}/${named || 0} - not send-ready`}
              </p>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
