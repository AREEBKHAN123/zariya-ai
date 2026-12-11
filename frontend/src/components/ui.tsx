import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../lib/api";

/** Load data on mount (and when deps change); `reload` refetches. */
export function useLoad<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!!path);
  const alive = useRef(true);
  const reload = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      const d = await api<T>("GET", path);
      if (alive.current) { setData(d); setError(""); }
    } catch (e: any) {
      if (alive.current) setError(e.message);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [path]);
  useEffect(() => { alive.current = true; reload(); return () => { alive.current = false; }; }, [reload, ...deps]);
  return { data, error, loading, reload, setData };
}

export function PageHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="max-w-2xl">
        <h1>{title}</h1>
        {sub && <p className="mt-1.5 text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Panel({ title, aside, children, className = "" }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel p-5 ${className}`}>
      {(title || aside) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {typeof title === "string" ? <h2>{title}</h2> : title}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function Spinner({ label }: { label?: string }) {
  return <span className="inline-flex items-center gap-2 text-muted"><span className="spin" />{label}</span>;
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p role="alert" className="rounded-lg bg-khata-wash px-3 py-2 text-sm text-[#9e2a22]">{children}</p>;
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line px-5 py-8 text-center">
      <p className="font-semibold">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-md text-sm text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** A button that runs an async action, shows progress and reports a failure inline. */
export function ActionButton({ run, children, className = "btn btn-primary", confirm, title }:
  { run: () => Promise<unknown>; children: ReactNode; className?: string; confirm?: string; title?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button type="button" title={title} className={className} disabled={busy} onClick={async () => {
        if (confirm && !window.confirm(confirm)) return;
        setBusy(true); setErr("");
        try { await run(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
      }}>{busy ? <span className="spin" /> : null}{children}</button>
      {err && <span role="alert" className="max-w-xs text-xs text-khata">{err}</span>}
    </span>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-lg border border-line bg-white p-0.5">
      {options.map(([v, l]) => (
        <button key={v} role="tab" aria-selected={value === v} onClick={() => onChange(v)}
          className={`rounded-md px-3 py-1.5 text-sm font-semibold ${value === v ? "bg-ink text-white" : "text-ink-2 hover:bg-line-2"}`}>{l}</button>
      ))}
    </div>
  );
}

export function Stat({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: "bad" | "good" }) {
  return (
    <div>
      <p className="text-sm text-muted">{label}</p>
      <p className={`num font-display text-2xl font-bold ${tone === "bad" ? "text-khata" : tone === "good" ? "text-green" : ""}`}>{value}</p>
      {note && <p className="text-xs text-muted">{note}</p>}
    </div>
  );
}

export function Grade({ g }: { g?: string }) {
  if (!g) return null;
  const tone = { A: "tag-good", B: "", C: "tag-warn", D: "tag-bad" }[g] ?? "";
  return <span className={`tag ${tone}`} title={`Credit grade ${g}`}>{g}</span>;
}
