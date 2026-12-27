import { Switch, Route, Redirect, useLocation } from "wouter";
import type { ComponentType, ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/queryClient";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth, useIsFaculty } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import AuthPage from "@/pages/auth-page";
import { ForgotPasswordPage, ResetPasswordPage } from "@/pages/password-reset";
import Dashboard from "@/pages/dashboard";
import TodaysTraining from "@/pages/todays-training";
import ReasoningProfile from "@/pages/reasoning-profile";
import KnowledgeCoverage from "@/pages/knowledge-coverage";
import ProgressHistory from "@/pages/progress-history";
import TrainingSettings from "@/pages/training-settings";
import FacultySettings from "@/pages/faculty-settings";
import ClubsPage, { SharingPage } from "@/pages/clubs";
import ClubPage from "@/pages/club";
import StudentProfilePage from "@/pages/student-profile";
import SheetsPage from "@/pages/sheets";
import SheetPage from "@/pages/sheet";
import BlogsPage from "@/pages/blogs";
import LandingPage from "@/pages/landing";
import PracticePage from "@/pages/practice";
import StatementHelperPage from "@/pages/statement-helper";
import WelcomePage from "@/pages/welcome";
import { AboutPage, ContactPage, PrivacyPage, TermsPage } from "@/pages/site-pages";
import NotFound from "@/pages/not-found";
import Layout from "@/components/layout";
import { navigation, type TrainingRoute } from "@/lib/navigation";
import { isStudentPage, lastAccountType, signInPath } from "@/lib/workspace";

function SettingsPage() { return useIsFaculty() ? <FacultySettings /> : <TrainingSettings />; }

const pages: Record<TrainingRoute, ComponentType> = {
  "/dashboard": Dashboard,
  "/today": TodaysTraining,
  "/reasoning": ReasoningProfile,
  "/clubs": ClubsPage,
  "/sheets": SheetsPage,
  "/blogs": BlogsPage,
  "/progress": ProgressHistory,
  "/settings": SettingsPage,
};

function ProtectedArea({ children, bare = false }: { children: ReactNode; bare?: boolean }) {
  const { user, isLoading, error, retry } = useAuth();
  const [location] = useLocation();
  if (isLoading) return <p className="p-8" role="status">Loading your account…</p>;
  if (error) return <div className="space-y-3 p-8"><p role="alert">Unable to load your account.</p><Button onClick={() => void retry()}>Retry</Button></div>;
  // Signed-out visitors sign in and come back to the page they asked for (U1 D53).
  if (!user) return <Redirect to={signInPath(location, lastAccountType())} />;
  // D64: practice, targets and Codeforces setup are student pages; faculty go to their clubs instead.
  if (user.accountType === "faculty" && isStudentPage(location)) return <Redirect to="/dashboard" replace />;
  return bare ? <>{children}</> : <Layout key={user.id}>{children}</Layout>;
}
export default function App() {
  return <QueryClientProvider client={queryClient}><AuthProvider><TooltipProvider><Toaster />
    <Switch>
      <Route path="/auth"><AuthPage kind="student" /></Route>
      <Route path="/faculty/auth"><AuthPage kind="faculty" /></Route>
      <Route path="/forgot-password" component={ForgotPasswordPage} />
      <Route path="/reset-password" component={ResetPasswordPage} />
      <Route path="/" component={LandingPage} />
      <Route path="/about" component={AboutPage} />
      <Route path="/contact" component={ContactPage} />
      <Route path="/privacy" component={PrivacyPage} />
      <Route path="/terms" component={TermsPage} />
      <Route path="/welcome"><ProtectedArea bare><WelcomePage /></ProtectedArea></Route>
      <Route path="/knowledge-coverage"><ProtectedArea><KnowledgeCoverage /></ProtectedArea></Route>
      <Route path="/clubs/sharing"><ProtectedArea><SharingPage /></ProtectedArea></Route>
      <Route path="/clubs/:clubId/students/:userId"><ProtectedArea><StudentProfilePage /></ProtectedArea></Route>
      <Route path="/clubs/:id"><ProtectedArea><ClubPage /></ProtectedArea></Route>
      <Route path="/sheets/:id"><ProtectedArea><SheetPage /></ProtectedArea></Route>
      <Route path="/statement-helper"><ProtectedArea><StatementHelperPage /></ProtectedArea></Route>
      <Route path="/practice/:key">{params => <ProtectedArea><PracticePage params={params as { key: string }} /></ProtectedArea>}</Route>
      {navigation.map(item => {
        const Page = pages[item.href];
        return <Route key={item.href} path={item.href}><ProtectedArea><Page /></ProtectedArea></Route>;
      })}
      <Route component={NotFound} />
    </Switch>
  </TooltipProvider></AuthProvider></QueryClientProvider>;
}
