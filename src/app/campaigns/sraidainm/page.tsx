import Link from "next/link";
import SraidainmWorkspace from "@/components/campaigns/sraidainm/SraidainmWorkspace";

export default function SraidainmCampaignPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/"
            className="text-xs font-medium text-emerald-700 hover:underline"
          >
            &larr; Ar ais chuig an bPríomhleathanach
          </Link>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Feachtas Sráidainm - Comharthaíocht Dhátheangach
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Roghnaigh do shráid ar an léarscáil chun tacaíocht a chlárú do chomharthaí
            sráide dátheangacha (Gaeilge &amp; Béarla). Nuair a shroichtear an tairseach,
            osclaítear cás oibre go huathoibríoch ar bhord an chomhairleora.
          </p>
        </div>
      </div>

      <SraidainmWorkspace />
    </main>
  );
}
