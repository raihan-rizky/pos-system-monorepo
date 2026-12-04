import Link from "next/link";
import { Activity, List } from "lucide-react";

const tabs = [
  { name: "Transaksi", href: "/history", Icon: List },
  { name: "Aktivitas", href: "/history?tab=aktivitas", Icon: Activity },
] as const;

export function HistoryActivityTabs({ active }: { active: (typeof tabs)[number]["name"] }) {
  return (
    <nav aria-label="Tampilan Riwayat Transaksi" className="flex items-center gap-1">
      {tabs.map(({ name, href, Icon }) => (
        <Link
          key={name}
          href={href}
          prefetch={false}
          aria-current={active === name ? "page" : undefined}
          className={`inline-flex min-h-11 items-center gap-2 rounded-t-lg border-b-2 px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 focus-visible:outline-offset-[-2px] ${active === name
            ? "border-brand-600 bg-brand-50 text-brand-800"
            : "border-transparent text-surface-600 hover:bg-surface-50 hover:text-surface-900"
          }`}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
          {name}
        </Link>
      ))}
    </nav>
  );
}
