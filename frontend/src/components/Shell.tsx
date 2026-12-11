import { useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useSession } from "../session";

type Item = { to: string; label: string; icon: ReactNode; staff?: boolean };

const I = (d: string) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const WORK: Item[] = [
  { to: "/", label: "Aaj ka khata", icon: I("M4 4h12a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4zM8 4v16M11 9h6M11 13h6") },
  { to: "/whatsapp", label: "WhatsApp", icon: I("M4 20l1.3-3.9A8 8 0 1 1 8 19.3zM9 10h.01M12 10h.01M15 10h.01"), staff: true },
  { to: "/migrate", label: "Migrate", icon: I("M4 7h11M11 3l4 4-4 4M20 17H9M13 13l-4 4 4 4") },
  { to: "/ask", label: "Ask", icon: I("M12 18h.01M9.1 9a3 3 0 1 1 4.4 2.7c-.9.5-1.5 1.2-1.5 2.3M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z") },
  { to: "/insights", label: "Leakage & credit", icon: I("M3 20h18M6 16V9M11 16V5M16 16v-4M21 16v-7") },
  { to: "/recovery", label: "Udhaar recovery", icon: I("M12 3v18M17 7.5C17 5.6 14.8 4 12 4S7 5.6 7 7.5 9.2 11 12 11s5 1.6 5 3.5S14.8 18 12 18s-5-1.6-5-3.5") },
];
const BIZ: Item[] = [
  { to: "/erps", label: "ERPs", icon: I("M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6") },
  { to: "/team", label: "Team & numbers", icon: I("M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM22 19v-1a4 4 0 0 0-3-3.9M16 4.1a4 4 0 0 1 0 7.8"), staff: true },
  { to: "/settings", label: "Settings", icon: I("M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 7 19.6a1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.5 15H3a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 4.4 9a1.6 1.6 0 0 0-.3-1.8L4 7.1A2 2 0 1 1 6.8 4.3l.1.1A1.6 1.6 0 0 0 9 4.7V4.5a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V11a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z") },
  { to: "/audit", label: "Audit log", icon: I("M9 12l2 2 4-4M12 3l8 4v5c0 5-3.5 8.5-8 9-4.5-.5-8-4-8-9V7z") },
];

export function Wordmark({ light }: { light?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <img src={light ? "/logo-dark.png" : "/logo.png"} alt="Zariya AI" className="h-7 w-auto" />
      <span lang="ur" dir="rtl" className={`font-urdu text-sm leading-none ${light ? "text-white/70" : "text-muted"}`} title="zariya: the means, the channel">ذریعہ</span>
    </span>
  );
}

function NavItems({ items, onPick }: { items: Item[]; onPick?: () => void }) {
  const { biz } = useSession();
  const staff = biz?.role === "staff";
  return (
    <>
      {items.filter((i) => !staff || i.staff).map((i) => (
        <NavLink key={i.to} to={i.to} end={i.to === "/"} onClick={onPick}
          className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-[0.93rem] font-medium ${isActive ? "bg-white/12 text-white" : "text-white/70 hover:bg-white/6 hover:text-white"}`}>
          {i.icon}{i.label}
        </NavLink>
      ))}
    </>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { biz, me, signOut, switchTenant, can } = useSession();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const memberships = me?.memberships || [];
  const roleLabel = { owner: "Owner", staff: "Staff", judge: "Judge (demo)", platform_admin: "Platform admin", platform_viewer: "Viewer" }[biz?.role || ""] || biz?.role;

  const side = (
    <div className="flex h-full flex-col gap-6 px-3 py-5">
      <div className="px-2"><Wordmark light /></div>
      <div className="px-2">
        {memberships.length > 1 ? (
          <label className="block">
            <span className="sr-only">Business</span>
            <select value={biz?.tenant} onChange={(e) => switchTenant(e.target.value)}
              className="w-full rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-sm font-semibold text-white">
              {memberships.map((m) => <option key={m.tenant} value={m.tenant} className="text-ink">{m.business}</option>)}
            </select>
          </label>
        ) : <p className="font-display text-[1.05rem] font-bold leading-tight text-white">{biz?.business}</p>}
        <p className="mt-0.5 text-xs text-white/55">{[biz?.city, roleLabel].filter(Boolean).join(" · ")}</p>
      </div>
      <nav aria-label="Main" className="flex flex-col gap-0.5"><NavItems items={WORK} onPick={() => setOpen(false)} /></nav>
      <nav aria-label="Business" className="flex flex-col gap-0.5">
        <p className="px-3 pb-1 text-xs text-white/40">Business</p>
        <NavItems items={BIZ} onPick={() => setOpen(false)} />
        {can("admin") && <NavLink to="/admin" className="rounded-lg px-3 py-2 text-[0.93rem] text-white/70 hover:bg-white/6">Platform admin</NavLink>}
      </nav>
      <div className="mt-auto border-t border-white/10 px-2 pt-4 text-sm">
        <p className="truncate text-white/80">{me?.email || (biz?.role === "judge" ? "Demo session (2 hours)" : "Access key")}</p>
        <button className="mt-1 text-white/55 underline-offset-2 hover:text-white hover:underline" onClick={signOut}>Sign out</button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="sticky top-0 hidden h-screen bg-ink lg:block">{side}</aside>
      {/* mobile */}
      <div className="sticky top-0 z-30 flex items-center justify-between bg-ink px-4 py-3 lg:hidden">
        <Wordmark light />
        <button className="rounded-md px-2 py-1 text-sm font-semibold text-white" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close" : "Menu"}</button>
      </div>
      {open && <div className="fixed inset-0 top-[52px] z-20 overflow-y-auto bg-ink lg:hidden">{side}</div>}
      <main key={loc.pathname} className="min-w-0">
        {biz?.demo && (
          <div className="border-b border-line bg-white px-5 py-2 text-sm text-muted lg:px-10">
            Sample data: <b className="text-ink">{biz.business}</b> is a fictional business. Every name, phone number and amount is made up.
          </div>
        )}
        <div className="mx-auto max-w-[1180px] px-5 py-7 lg:px-10 lg:py-9">{children}</div>
      </main>
    </div>
  );
}
