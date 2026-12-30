"use client";

import { useMemo, useState } from "react";
import { nextdoorDraftWarnings } from "@/lib/irish-form";

type PostRow = {
  id: string;
  title: string;
  platform: string;
  stage: string;
  draftText: string;
  ownerName: string;
};

export default function PostsBoard({
  posts,
  councillors,
}: {
  posts: PostRow[];
  councillors: { id: string; name: string }[];
}) {
  const [title, setTitle] = useState("");
  const [platform, setPlatform] = useState("nextdoor");
  const [draftText, setDraftText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const warnings = useMemo(
    () => (platform === "nextdoor" ? nextdoorDraftWarnings(draftText) : []),
    [platform, draftText]
  );

  async function handleSave() {
    setMessage(null);
    setSaving(true);
    try {
      const res = await fetch("/api/backoffice/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          platform,
          draftText,
          ownerName: councillors[0]?.name ?? "",
        }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setMessage(data.error ?? "Níor sábháladh an dréacht.");
        return;
      }
      setTitle("");
      setDraftText("");
      setMessage("Dréacht sábháilte. Athlódáil an leathanach chun é a fheiceáil.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-2">
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-900">Dréacht nua</h2>
        <label className="mt-3 block text-xs text-slate-600">
          Teideal
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="mt-3 block text-xs text-slate-600">
          Ardán
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="nextdoor">Nextdoor</option>
            <option value="facebook">Facebook</option>
            <option value="x">X</option>
          </select>
        </label>
        <label className="mt-3 block text-xs text-slate-600">
          Téacs
          <textarea
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            rows={7}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        {warnings.map((warning) => (
          <p key={warning} className="mt-2 text-xs font-medium text-amber-800">
            {warning}
          </p>
        ))}
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving || !title.trim() || !draftText.trim()}
          className="mt-4 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {saving ? "Ag sábháil..." : "Sábháil dréacht"}
        </button>
        {message && <p className="mt-2 text-xs text-slate-600">{message}</p>}
      </section>

      <section className="space-y-3">
        {posts.length === 0 && (
          <p className="text-sm text-slate-500">Níl poist ar an bpleanálaí fós.</p>
        )}
        {posts.map((post) => (
          <article
            key={post.id}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="text-sm font-semibold text-slate-900">{post.title}</div>
            <div className="mt-1 text-xs text-slate-500">
              {post.platform} - {post.stage}
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
              {post.draftText}
            </p>
          </article>
        ))}
      </section>
    </div>
  );
}
