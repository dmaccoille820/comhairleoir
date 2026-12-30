import Link from "next/link";

const LINKS = [
  { href: "/", ga: "Taisclár", en: "Dashboard" },
  { href: "/streets", ga: "Sráideanna", en: "Streets" },
  { href: "/groups", ga: "Grúpaí", en: "Groups" },
  { href: "/funding", ga: "Maoiniú", en: "Funding" },
  { href: "/posts", ga: "Poist shóisialta", en: "Social posts" },
  { href: "/joint", ga: "Dréachtaí comhpháirteacha", en: "Joint drafts" },
  { href: "/campaigns/sraidainm", ga: "Feachtas Sráidainm", en: "Signage campaign" },
];

export default function SiteNav() {
  return (
    <header className="border-b border-slate-200 bg-white">
      <nav className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
        <Link href="/" className="text-sm font-semibold text-emerald-800">
          Oifig an Chomhairleora
        </Link>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-slate-600 hover:text-emerald-800"
            >
              {link.ga}
              <span className="ml-1 text-xs text-slate-400">{link.en}</span>
            </Link>
          ))}
        </div>
      </nav>
    </header>
  );
}
