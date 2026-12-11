# Zariya AI web app

React + Vite + TypeScript + Tailwind v4. Talks only to `/api` on the same origin (Amplify proxies it to API Gateway).

```bash
npm ci
npm run dev      # http://localhost:5173, proxies /api to the local dev server on :8787 (python scripts/dev_server.py)
npm run build    # dist/, served by scripts/dev_server.py and deployed by scripts/deploy_web.py
```

- `src/lib/auth.ts`: sign-in (Amazon Cognito SRP via `amazon-cognito-identity-js` v10, the local dev issuer, access keys, demo sessions).
- `src/session.tsx`: who is signed in, which business, role, connected ERPs.
- `src/components/Parchi.tsx`: the approval slip used for every ERP write the owner approves.
- `src/pages/*`: one file per screen. Charts follow the dataviz rules: one hue, table view, labels on the top values only.

All data shown in the demo businesses is fictional.
