import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-6 py-16">
      <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <span className="inline-flex items-center rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
          Oifig an Chomhairleora &bull; Córas Bainistíochta
        </span>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          Feachtais Phobail &amp; Ualach Oibre
        </h1>
        <p className="mt-3 max-w-2xl text-base text-slate-600">
          Córas lárnach chun feachtais áitiúla, obair cháis toghthóirí, cruinnithe
          coiste, agus obair pháirtí a rianú go slán faoi GDPR — le comhtháthú
          uathoibríoch le GitHub Projects.
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <Link
            href="/campaigns/sraidainm"
            className="group rounded-xl border border-emerald-200 bg-emerald-50/50 p-5 transition hover:border-emerald-400 hover:bg-emerald-50"
          >
            <div className="text-sm font-semibold text-emerald-900">
              Feachtas #1: Sráidainm &rarr;
            </div>
            <p className="mt-1 text-xs text-emerald-800">
              Léarscáil idirghníomhach (Leaflet + OpenStreetMap) chun tacaíocht do
              chomharthaí sráide dátheangacha a bhailiú.
            </p>
          </Link>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
            <div className="text-sm font-semibold text-slate-800">
              Ualach Oibre &amp; Obair Cháis
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Sioncrónú uathoibrithe le GitHub Projects v2 (Cineál Oibre, Feachtas,
              Stádas, Tosaíocht) gan sonraí pearsanta a nochtadh.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
