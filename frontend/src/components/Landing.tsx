/* Sign-in page story: one animated scene (message -> draft -> ERP) and a product explainer below the fold. */

export function EntryScene() {
  return (
    <div aria-hidden="true" className="scene relative mt-10 max-w-md">
      <div className="scene-msg ml-auto w-fit max-w-[19rem] rounded-2xl rounded-tr-sm bg-[#1f6f54] px-4 py-2.5 text-[0.95rem] shadow-lg">
        <p className="text-[0.72rem] text-[#a7f3d0]">Salman (staff), WhatsApp</p>
        <p className="type">Rashid ko 10 Dalda diye, 2000 cash mila</p>
      </div>
      <div className="scene-draft mt-4 rounded-xl bg-[#fffdf8] p-4 text-ink shadow-xl">
        <div className="flex items-center justify-between text-[0.72rem] font-semibold text-green">
          <span>Draft sale, waiting for owner</span><span className="num text-muted">#A-1042</span>
        </div>
        <p className="mt-1 font-display text-lg font-bold">Rashid</p>
        <div className="mt-1 grid grid-cols-[1fr_auto] gap-y-0.5 text-sm">
          <span>10 Dalda @ 2,650</span><span className="num">Rs 26,500</span>
          <span>Cash mila</span><span className="num">− 2,000</span>
          <span className="font-semibold text-khata">Udhaar</span><span className="num font-semibold text-khata">Rs 24,500</span>
        </div>
        <div className="mt-3 flex gap-2">
          <span className="scene-approve btn btn-go btn-sm">Approve</span>
          <span className="btn btn-quiet btn-sm">Reject</span>
        </div>
      </div>
      <div className="scene-done mt-3 flex items-center gap-2 text-sm text-white/80">
        <span className="grid h-5 w-5 place-items-center rounded-full bg-green-fill text-ink"><svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg></span>
        Written to Odoo and ERPNext, with the chat line as proof
      </div>
    </div>
  );
}

const steps = [
  ["Migrate", "Upload old Excel khata, WhatsApp chat exports and parchi photos. Zariya merges “Rashid bhai” and “Rasheed”, turns “4.5k” into 4,500 and shows every fix in a Data X-ray before anything is written."],
  ["Sync every day", "Staff keep sending normal WhatsApp messages and photos. Each one becomes a draft sale, purchase or payment in the right ERP format."],
  ["Owner approves", "Nothing reaches the ERP or a customer until the owner taps Approve. Every decision is in the audit log: who, when, what changed."],
  ["Ask and act", "“Sab se zyada udhaar kis pe hai?” gets an answer with a chart and its sources. Reminders for overdue udhaar are drafted for you to send."],
];

const finds = [
  ["Maal gaya, bill nahi", "Goods delivered on WhatsApp with no bill in the books, and the chat line that proves it."],
  ["Galti Pakar", "The same sale with different numbers in the sheet, the chat and the parchi, side by side."],
  ["Credit score", "Days to pay, overdue amount, promises kept or broken, for every customer."],
  ["Subah ki report", "At 8 every morning: yesterday's sales, cash in, top udhaar and today's promises."],
];

export function Explainer({ onDemo, busy }: { onDemo: () => void; busy: boolean }) {
  return (
    <div className="bg-surface">
      <section className="mx-auto max-w-5xl px-6 py-20">
        <h2 className="max-w-2xl text-balance font-display text-[2rem] leading-tight">Shops already run on WhatsApp. Zariya makes that the front door of a real ERP.</h2>
        <p className="mt-4 max-w-2xl text-muted">ERPs fail in small businesses because someone has to type everything in, first the old data and then every sale. Zariya does the typing. The owner only checks and approves.</p>
        <ol className="mt-12 grid gap-x-10 gap-y-10 md:grid-cols-2">
          {steps.map(([h, b], i) => (
            <li key={h} className="flex gap-4">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink font-display font-bold text-white num">{i + 1}</span>
              <div><h3 className="text-lg">{h}</h3><p className="mt-1 text-muted">{b}</p></div>
            </li>
          ))}
        </ol>
      </section>

      <section className="bg-paper">
        <div className="mx-auto grid max-w-5xl gap-12 px-6 py-20 md:grid-cols-[0.9fr_1.1fr]">
          <div>
            <h2 className="text-balance font-display text-[1.7rem] leading-tight">It finds the money that slips through</h2>
            <p className="mt-3 text-muted">The same sale often lives in three places: the Excel sheet, the WhatsApp chat and a paper parchi. Zariya matches them and shows where they disagree.</p>
            <p className="mt-6 font-display text-[2.6rem] font-bold leading-none text-green num">Rs 969,750</p>
            <p className="mt-2 text-sm text-muted">delivered but never billed, found in the fictional 500-customer demo distributor</p>
          </div>
          <dl className="grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2">
            {finds.map(([h, b]) => (
              <div key={h} className="bg-surface p-5"><dt className="font-semibold">{h}</dt><dd className="mt-1 text-sm text-muted">{b}</dd></div>
            ))}
          </dl>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-6 py-20">
        <div className="grid gap-10 md:grid-cols-3">
          <div><h3>Numbers come from code</h3><p className="mt-1 text-sm text-muted">AI reads the messy text. Every total, rate and score is calculated in code, so it adds up.</p></div>
          <div><h3>Your ERP, your choice</h3><p className="mt-1 text-sm text-muted">Odoo and ERPNext live, with Zoho Books, QuickBooks, Xero and more on the same data model. No lock-in.</p></div>
          <div><h3>Built on AWS</h3><p className="mt-1 text-sm text-muted">Bedrock with Guardrails, Step Functions for approvals, data encrypted and separated per business.</p></div>
        </div>
        <div className="mt-14 flex flex-col items-start justify-between gap-5 rounded-2xl bg-ink px-8 py-8 text-white md:flex-row md:items-center">
          <div>
            <p className="text-balance font-display text-xl font-bold">See it on a fictional distributor's books</p>
            <p className="mt-1 text-sm text-white/70">2 hours, no sign-up. ERP writes and messages still wait for your approval.</p>
          </div>
          <button className="btn btn-go px-6 py-2.5" disabled={busy} onClick={onDemo}>{busy && <span className="spin" />}Demo shuru karein</button>
        </div>
        <p className="mt-8 text-xs text-muted">All demo data is fictional. Zariya (ذریعہ) means “the means, the channel”. <a href="/privacy.html">Privacy</a></p>
      </section>
    </div>
  );
}
