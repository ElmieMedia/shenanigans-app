"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [["/", "Home"], ["/references", "References"], ["/footage", "Footage"], ["/calendar", "Calendar"], ["/leads", "Leads"], ["/clients", "Clients"], ["/websites", "Websites"], ["/reports", "Reports"], ["/money", "Money"], ["/settings", "Settings"]];

export default function Nav() {
  const path = usePathname();
  if (["/login", "/a/", "/o/", "/s/", "/r/"].some((x) => path.startsWith(x))) return null;
  return (
    <nav className="sticky top-0 z-10 bg-ink/95 backdrop-blur border-b border-line overflow-x-auto">
      <ul className="flex gap-1 p-2 min-w-max">
        {LINKS.map(([href, label]) => {
          const on = href === "/" ? path === "/" : path.startsWith(href);
          return <li key={href}><Link href={href} className={`block rounded-lg px-3 py-2 text-sm ${on ? "bg-flame text-black font-semibold" : "text-mute"}`}>{label}</Link></li>;
        })}
      </ul>
    </nav>
  );
}
