import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Shell } from "./components/Shell";
import { Spinner } from "./components/ui";
import SignIn from "./pages/SignIn";
import { SessionProvider, useSession } from "./session";

const Home = lazy(() => import("./pages/Home"));
const WhatsApp = lazy(() => import("./pages/WhatsApp"));
const Migrate = lazy(() => import("./pages/Migrate"));
const Ask = lazy(() => import("./pages/Ask"));
const Insights = lazy(() => import("./pages/Insights"));
const Recovery = lazy(() => import("./pages/Recovery"));
const Erps = lazy(() => import("./pages/Erps"));
const Team = lazy(() => import("./pages/Team"));
const Settings = lazy(() => import("./pages/Settings"));
const Audit = lazy(() => import("./pages/Audit"));
const Admin = lazy(() => import("./pages/Admin"));
const Onboarding = lazy(() => import("./pages/Onboarding"));

const Loading = () => <div className="flex min-h-[50vh] items-center justify-center"><Spinner label="Loading…" /></div>;

function Gate() {
  const { status, biz } = useSession();
  if (status === "loading") return <Loading />;
  if (status === "signed_out") return <SignIn />;
  if (status === "onboarding") return <Suspense fallback={<Loading />}><Onboarding /></Suspense>;
  if (status === "admin") return <Suspense fallback={<Loading />}><Admin /></Suspense>;
  const staff = biz?.role === "staff";
  return (
    <Shell>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={staff ? <Navigate to="/whatsapp" replace /> : <Home />} />
          <Route path="/whatsapp" element={<WhatsApp />} />
          <Route path="/team" element={<Team />} />
          {!staff && <>
            <Route path="/migrate" element={<Migrate />} />
            <Route path="/ask" element={<Ask />} />
            <Route path="/insights" element={<Insights />} />
            <Route path="/recovery" element={<Recovery />} />
            <Route path="/erps" element={<Erps />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/audit" element={<Audit />} />
            <Route path="/admin" element={<Admin />} />
          </>}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Shell>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <SessionProvider><Gate /></SessionProvider>
    </BrowserRouter>
  );
}
