export const rs = (n: number | null | undefined) => "Rs " + Math.round(Number(n) || 0).toLocaleString("en-US");
export const rsShort = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e7) return `Rs ${(n / 1e7).toFixed(a >= 1e8 ? 0 : 1)} crore`;
  if (a >= 1e5) return `Rs ${(n / 1e5).toFixed(a >= 1e6 ? 0 : 1)} lakh`;
  return rs(n);
};
export const int = (n: number | null | undefined) => Math.round(Number(n) || 0).toLocaleString("en-US");
export const pct = (n: number) => `${Math.round(n * 100)}%`;

export function when(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso.endsWith("Z") || iso.includes("+") ? iso : iso + "Z");
  if (isNaN(+d)) return iso;
  const s = (Date.now() - +d) / 1000;
  if (s < 60) return "abhi";
  if (s < 3600) return `${Math.floor(s / 60)} min pehle`;
  if (s < 86400) return `${Math.floor(s / 3600)} ghante pehle`;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + " " + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

export const ERP_NAMES: Record<string, string> = {
  odoo: "Odoo", erpnext: "ERPNext", dolibarr: "Dolibarr", zoho_books: "Zoho Books", quickbooks: "QuickBooks", xero: "Xero",
  salesforce: "Salesforce", sap_b1: "SAP Business One", netsuite: "NetSuite", dynamics_bc: "Dynamics 365 BC", sage: "Sage", tally: "Tally Prime",
};
export const erpName = (k?: string) => (k ? ERP_NAMES[k] || k : "");
