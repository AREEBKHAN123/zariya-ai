import { useEffect, useState, type FormEvent } from "react";
import { confirmPassword, confirmSignUp, forgotPassword, loadAuthConfig, resendCode, signIn, signUp, useKey, type AuthConfig } from "../lib/auth";
import { Wordmark } from "../components/Shell";
import { ErrorNote, Seg } from "../components/ui";
import { useSession } from "../session";

type Step = "signin" | "signup" | "confirm" | "forgot" | "reset";

export default function SignIn() {
  const { reload, error: sessionError } = useSession();
  const [cfg, setCfg] = useState<AuthConfig | null>(null);
  const [step, setStep] = useState<Step>("signin");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(sessionError || "");
  const [note, setNote] = useState("");
  const [demoBusy, setDemoBusy] = useState(false);
  const [key, setKey] = useState("");

  useEffect(() => { loadAuthConfig().then(setCfg); }, []);
  const accounts = cfg && cfg.mode !== "off";

  async function run(fn: () => Promise<void>) {
    setBusy(true); setErr(""); setNote("");
    try { await fn(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (step === "signin") {
        if ((await signIn(email, password)) === "confirm") { setStep("confirm"); setNote("Confirm your email first: enter the code we sent."); return; }
        await reload();
      } else if (step === "signup") {
        if ((await signUp(email, password, name)) === "ok") return reload();
        setStep("confirm"); setNote(`We sent a 6-digit code to ${email}.`);
      } else if (step === "confirm") {
        await confirmSignUp(email, code);
        await signIn(email, password); await reload();
      } else if (step === "forgot") {
        await forgotPassword(email); setStep("reset"); setNote(`If ${email} has an account, a reset code is on its way.`);
      } else if (step === "reset") {
        await confirmPassword(email, code, password); setStep("signin"); setNote("Password changed. Sign in with the new one."); setPassword("");
      }
    });
  };

  async function demo(business?: string) {
    setDemoBusy(true); setErr("");
    try {
      const r = await fetch("/api/demo/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(business ? { business } : {}) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Demo is not available right now.");
      useKey(d.token, "demo");
      await reload();
    } catch (e: any) { setErr(e.message); } finally { setDemoBusy(false); }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <section className="relative flex flex-col overflow-hidden bg-ink px-8 py-10 text-white lg:min-h-screen lg:px-14">
        <Wordmark light />
        <div className="my-auto max-w-lg py-14">
          <h1 className="font-display text-[2.6rem] font-bold leading-[1.05] tracking-tight lg:text-[3.3rem]">WhatsApp aur Excel se ERP tak.</h1>
          <p className="mt-5 max-w-md text-lg text-white/75">
            Zariya reads your chats, khata sheets and parchis, cleans them, and writes them into a real ERP. Your staff keep using WhatsApp. Nothing reaches the ERP until you approve it.
          </p>
        </div>
        {/* a ledger fragment: the one thing every shop already knows */}
        <div aria-hidden="true" className="relative mt-12 max-w-md rotate-[-1.2deg] rounded-[3px] bg-[#fffdf8] p-4 pl-12 text-ink shadow-xl">
          <span className="absolute bottom-3 left-8 top-3 w-[1.5px] bg-khata/60" />
          {[["Rashid bhai ko 10 Dalda diye", "Rs 15,000"], ["Haji Akram se wasooli", "Rs 20,000"], ["Bilal Store, 2 ctn chai", "Rs 9,400"]].map(([a, b]) => (
            <div key={a} className="flex justify-between border-b border-[#e4ecf3] py-1.5 text-sm last:border-0"><span>{a}</span><span className="num font-semibold">{b}</span></div>
          ))}
        </div>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <h2 className="text-2xl">{{ signin: "Sign in", signup: "Create your account", confirm: "Check your email", forgot: "Reset password", reset: "Choose a new password" }[step]}</h2>
          {accounts ? (
            <>
              {(step === "signin" || step === "signup") && (
                <div className="mt-4"><Seg label="Account" value={step} onChange={(v) => { setStep(v); setErr(""); }} options={[["signin", "Sign in"], ["signup", "New account"]]} /></div>
              )}
              {cfg?.mode === "dev" && <p className="mt-3 rounded-md bg-amber-wash px-3 py-2 text-xs text-[#8a5a12]">Local development sign-in: any email works, no password check. AWS uses Amazon Cognito.</p>}
              <form onSubmit={submit} className="mt-5 space-y-4">
                {step === "signup" && (
                  <div><label className="label" htmlFor="name">Your name</label><input id="name" className="field" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" /></div>
                )}
                <div><label className="label" htmlFor="email">Email</label>
                  <input id="email" className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" disabled={step === "confirm" || step === "reset"} /></div>
                {(step === "confirm" || step === "reset") && (
                  <div><label className="label" htmlFor="code">Code from the email</label>
                    <input id="code" className="field num tracking-widest" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="one-time-code" /></div>
                )}
                {step !== "forgot" && step !== "confirm" && (
                  <div><label className="label" htmlFor="pw">{step === "reset" ? "New password" : "Password"}</label>
                    <input id="pw" className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                      required={cfg?.mode !== "dev"} minLength={cfg?.mode === "dev" ? 0 : step === "signin" ? 1 : 10} autoComplete={step === "signin" ? "current-password" : "new-password"} />
                    {step !== "signin" && cfg?.mode !== "dev" && <p className="mt-1 text-xs text-muted">At least 10 characters, with a number and a lowercase letter.</p>}
                  </div>
                )}
                {note && <p className="text-sm text-green">{note}</p>}
                <ErrorNote>{err}</ErrorNote>
                <button className="btn btn-primary w-full py-2.5" disabled={busy}>{busy && <span className="spin" />}
                  {{ signin: "Sign in", signup: "Create account", confirm: "Confirm email", forgot: "Send reset code", reset: "Change password" }[step]}</button>
              </form>
              <div className="mt-3 flex justify-between text-sm">
                {step === "signin" && cfg?.mode === "cognito" && <button className="text-green" onClick={() => setStep("forgot")}>Forgot password?</button>}
                {step === "confirm" && <button className="text-green" onClick={() => run(async () => { await resendCode(email); setNote("New code sent."); })}>Send a new code</button>}
                {step !== "signin" && step !== "signup" && <button className="text-muted" onClick={() => { setStep("signin"); setErr(""); setNote(""); }}>Back to sign in</button>}
              </div>
            </>
          ) : (
            <p className="mt-3 text-sm text-muted">{cfg ? "Accounts are not switched on for this deployment yet. Try the demo, or use an access key." : "Loading…"}</p>
          )}

          <div className="mt-8 border-t border-line pt-6">
            <p className="font-semibold">Just looking?</p>
            <p className="mt-1 text-sm text-muted">Open a fictional distributor's books for 2 hours. No sign-up. ERP writes and messages still need your approval.</p>
            <button className="btn btn-go mt-3 w-full py-2.5" disabled={demoBusy} onClick={() => demo()}>{demoBusy && <span className="spin" />}Demo shuru karein</button>
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer text-muted">I have an access key</summary>
              <form className="mt-2 flex gap-2" onSubmit={async (e) => { e.preventDefault(); useKey(key.trim()); await reload(); }}>
                <input className="field" type="password" placeholder="Access key" value={key} onChange={(e) => setKey(e.target.value)} required autoComplete="off" aria-label="Access key" />
                <button className="btn btn-quiet">Open</button>
              </form>
            </details>
          </div>
        </div>
      </section>
    </div>
  );
}
