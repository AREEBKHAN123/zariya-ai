import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, setActiveTenant, setUnauthorizedHandler } from "./lib/api";
import { hasSession, loadAuthConfig, sessionKind, signOut as authSignOut, useKey } from "./lib/auth";

export type Membership = { tenant: string; role: string; business: string };
export type AuthMe = { signed_in: boolean; email?: string; name?: string; admin: boolean; tenant: string | null; role: string; memberships: Membership[] };
export type Biz = { tenant: string; role: string; business: string; city?: string; kind?: string; erps: string[]; status?: string;
  network_code?: string; settings: Record<string, any>; demo?: boolean };
export type Erp = { erp: string; display_name: string; tier: string; connection: string; selected: boolean; self_hosted: boolean;
  required_creds: string[]; status_note?: string; mapping?: Record<string, string>; capabilities?: string[] };

type State = { status: "loading" | "signed_out" | "onboarding" | "ready" | "admin"; me?: AuthMe; biz?: Biz; erps: Erp[]; error?: string };
type Ctx = State & {
  reload: () => Promise<void>;
  refreshErps: () => Promise<void>;
  switchTenant: (t: string) => Promise<void>;
  signOut: () => void;
  can: (what: "approve" | "settings" | "admin") => boolean;
  liveErps: Erp[];
};

const C = createContext<Ctx | null>(null);
export const useSession = () => useContext(C)!;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [s, setS] = useState<State>({ status: "loading", erps: [] });

  const reload = useCallback(async () => {
    await loadAuthConfig();
    // one-click links "#key=..." (the part after # never reaches a server)
    const hp = new URLSearchParams(location.hash.slice(1));
    if (hp.get("key")) {
      useKey(hp.get("key")!);
      hp.delete("key");
      history.replaceState(null, "", location.pathname + location.search + (hp.toString() ? "#" + hp : ""));
    }
    if (!hasSession()) return setS({ status: "signed_out", erps: [] });
    try {
      const me = await api<AuthMe>("GET", "/api/auth/me");
      if (me.role === "user") return setS({ status: "onboarding", me, erps: [] });
      if (me.role === "platform_admin" || me.role === "platform_viewer") {
        if (!me.tenant || me.tenant === "platform") return setS({ status: "admin", me, erps: [] });
      }
      const [biz, erps] = await Promise.all([api<Biz>("GET", "/api/me"), api<{ erps: Erp[] }>("GET", "/api/erps")]);
      setS({ status: "ready", me, biz, erps: erps.erps });
    } catch (e: any) {
      if (e.status === 401) return setS({ status: "signed_out", erps: [], error: e.message });
      setS({ status: "signed_out", erps: [], error: e.message });
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => setS({ status: "signed_out", erps: [], error: "Session ended. Sign in again." }));
    reload();
  }, [reload]);

  const refreshErps = useCallback(async () => {
    const erps = await api<{ erps: Erp[] }>("GET", "/api/erps");
    setS((x) => ({ ...x, erps: erps.erps }));
  }, []);

  const switchTenant = useCallback(async (t: string) => { setActiveTenant(t); await reload(); }, [reload]);
  const signOut = useCallback(() => { authSignOut(); setS({ status: "signed_out", erps: [] }); }, []);

  const role = s.biz?.role || s.me?.role || "";
  const can = (what: "approve" | "settings" | "admin") =>
    what === "admin" ? ["platform_admin", "platform_viewer"].includes(s.me?.role || "")
      : what === "settings" ? ["owner", "platform_admin"].includes(role)
        : ["owner", "judge", "platform_admin"].includes(role);

  return (
    <C.Provider value={{ ...s, reload, refreshErps, switchTenant, signOut, can, liveErps: s.erps.filter((e) => e.connection === "connected") }}>
      {children}
    </C.Provider>
  );
}

export const isDemoSession = () => sessionKind() === "key";
