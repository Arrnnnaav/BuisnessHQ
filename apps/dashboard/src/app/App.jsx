import { createContext, lazy, Suspense, useContext, useState } from "react";
import { BrowserRouter, createBrowserRouter, createRoutesFromElements, Navigate, Route, RouterProvider, Routes } from "react-router-dom";
import { SignIn } from "../core/auth/SignIn.jsx";
import { session } from "../services/api.js";
import { AppShell } from "../layouts/AppShell.jsx";
import { PluginHost } from "../plugins/plugin-host/PluginHost.jsx";
import { useNavigation } from "../hooks/useNavigation.js";
import { HomePage } from "../core/home/HomePage.jsx";
import { CompanyBrainPage } from "../core/company-brain/CompanyBrainPage.jsx";
import { NeedsYouPage } from "../core/needs-you/NeedsYouPage.jsx";
import { AskPage } from "../core/ask/AskPage.jsx";
import { BusinessProfilePage } from "../core/business-profile/BusinessProfilePage.jsx";
import { TasksPage } from "../core/tasks/TasksPage.jsx";
import { AppsPage } from "../core/apps/AppsPage.jsx";
import { MarketplacePage } from "../core/marketplace/MarketplacePage.jsx";
import { ConnectionsPage } from "../core/connections/ConnectionsPage.jsx";
import { TestLabPage } from "../core/test-lab/TestLabPage.jsx";
import { ActivityPage } from "../core/activity/ActivityPage.jsx";
import { SettingsPage } from "../core/settings/SettingsPage.jsx";
import { PointAIGuidePage } from "../core/pointai/PointAIGuidePage.jsx";
import { PublicBookingPage } from "../core/booking/PublicBookingPage.jsx";

const AccountingPage = lazy(() => import("../core/accounting/AccountingPage.jsx").then((module) => ({ default: module.AccountingPage })));
const FinancialReportsPage = lazy(() => import("../core/accounting/FinancialReportsPage.jsx").then((module) => ({ default: module.FinancialReportsPage })));
const ReceivablesPage = lazy(() => import("../core/receivables/ReceivablesPage.jsx").then((module) => ({ default: module.ReceivablesPage })));
const PayablesPage = lazy(() => import("../core/payables/PayablesPage.jsx").then((module) => ({ default: module.PayablesPage })));
const BankReconciliationPage = lazy(() => import("../core/bank-reconciliation/BankReconciliationPage.jsx").then((module) => ({ default: module.BankReconciliationPage })));
const IndiaBillingPage = lazy(() => import("../core/india-billing/IndiaBillingPage.jsx").then((module) => ({ default: module.IndiaBillingPage })));
const WhatsAppAutomationPage = lazy(() => import("../core/whatsapp-automation/WhatsAppAutomationPage.jsx").then((module) => ({ default: module.WhatsAppAutomationPage })));
const SocialPublishingPage = lazy(() => import("../core/social-publishing/SocialPublishingPage.jsx").then((module) => ({ default: module.SocialPublishingPage })));

const NavigationContext = createContext(null);
const RoutedShell = () => <AppShell navigation={useContext(NavigationContext)} badges={{}} company="BusinessOS" />;
const RoutedHome = () => <HomePage navigation={useContext(NavigationContext)} />;
const RoutedApps = () => <AppsPage navigation={useContext(NavigationContext)} />;
const RoutedMarketplace = () => <MarketplacePage navigation={useContext(NavigationContext)} />;
const RoutedPlugin = () => <PluginHost navigation={useContext(NavigationContext)} />;
let authenticatedRouter;

function AuthenticatedApp({ navigation }) {
  // StrictMode renders components twice in development; reuse one router so it
  // does not leave a second browser history listener behind.
  authenticatedRouter ??= createBrowserRouter(createRoutesFromElements(
    <Route element={<RoutedShell />}>
      <Route index element={<Navigate to="/home" replace />} />
      <Route path="/home" element={<RoutedHome />} />
      <Route path="/company-brain" element={<CompanyBrainPage />} />
      <Route path="/needs-you" element={<NeedsYouPage />} />
      <Route path="/ask" element={<AskPage />} />
      <Route path="/business-profile" element={<BusinessProfilePage />} />
      <Route path="/tasks" element={<TasksPage />} />
      <Route path="/accounting" element={<Suspense fallback={<p className="notice" role="status">Loading accounting…</p>}><AccountingPage /></Suspense>} />
      <Route path="/financial-reports" element={<Suspense fallback={<p className="notice" role="status">Loading reports…</p>}><FinancialReportsPage /></Suspense>} />
      <Route path="/receivables" element={<Suspense fallback={<p className="notice" role="status">Loading invoices…</p>}><ReceivablesPage /></Suspense>} />
      <Route path="/payables" element={<Suspense fallback={<p className="notice" role="status">Loading payables…</p>}><PayablesPage /></Suspense>} />
      <Route path="/bank-reconciliation" element={<Suspense fallback={<p className="notice" role="status">Loading bank reconciliation…</p>}><BankReconciliationPage /></Suspense>} />
      <Route path="/billing" element={<Suspense fallback={<p className="notice" role="status">Loading billing…</p>}><IndiaBillingPage /></Suspense>} />
      <Route path="/whatsapp-automation" element={<Suspense fallback={<p className="notice" role="status">Loading WhatsApp automation…</p>}><WhatsAppAutomationPage /></Suspense>} />
      <Route path="/social-publishing" element={<Suspense fallback={<p className="notice" role="status">Loading content calendar…</p>}><SocialPublishingPage /></Suspense>} />
      <Route path="/apps" element={<RoutedApps />} />
      <Route path="/marketplace" element={<RoutedMarketplace />} />
      <Route path="/connections" element={<ConnectionsPage />} />
      <Route path="/test-lab" element={<TestLabPage />} />
      <Route path="/activity" element={<ActivityPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/pointai-guide" element={<PointAIGuidePage />} />
      <Route path="/apps/:pluginId/*" element={<RoutedPlugin />} />
      <Route path="*" element={<Navigate to="/home" replace />} />
    </Route>
  ));
  return <NavigationContext.Provider value={navigation}><RouterProvider router={authenticatedRouter} /></NavigationContext.Provider>;
}

export function App() {
  const isPublicBooking = /^\/book\/[a-f0-9-]+$/.test(window.location.pathname);
  const [signedIn, setSignedIn] = useState(() => Boolean(session.get()));
  const navigation = useNavigation(signedIn && !isPublicBooking);

  if (isPublicBooking) return <BrowserRouter><Routes><Route path="/book/:ownerId" element={<PublicBookingPage />} /></Routes></BrowserRouter>;

  // The server gates every /api/ route behind sign-in, so an expired or missing token
  // means show sign-in rather than an empty shell (plan section 89).
  const rejected = navigation.error?.status === 401;
  if (!signedIn || rejected) {
    return <SignIn onSignedIn={() => { setSignedIn(true); navigation.reload(); }} />;
  }

  return <AuthenticatedApp navigation={navigation} />;
}
