import { useState, useEffect } from "react";
import { Switch, Route } from "wouter";
import { queryClient, apiRequest } from "./lib/queryClient";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import Sidebar from "@/components/layout/sidebar";
import Header from "@/components/layout/header";
import Dashboard from "@/pages/dashboard";
import Assignments from "@/pages/assignments";
import Submissions from "@/pages/submissions";
import UploadPage from "@/pages/upload";
import GradingResults from "@/pages/grading-results";
import Settings from "@/pages/settings";
import SearchPage from "@/pages/search";
import Login from "@/pages/login";
import StudentPortal from "@/pages/student-portal";
import StudentAssignmentPortal from "@/pages/student-assignment-portal";
import NotFound from "@/pages/not-found";

function AuthenticatedRouter() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  return (
    <div className="flex h-[100dvh] overflow-hidden bg-background">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-card focus:px-4 focus:py-3 focus:text-foreground focus:shadow-lg">
        Skip to content
      </a>
      <Sidebar mobileOpen={mobileNavOpen} onMobileOpenChange={setMobileNavOpen} />
      <div className="min-w-0 flex-1 flex flex-col overflow-hidden">
        <Header onMenuClick={() => setMobileNavOpen(true)} />
        <main id="main-content" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
          <Switch>
            <Route path="/" component={Dashboard} />
            <Route path="/assignments" component={Assignments} />
            <Route path="/submissions" component={Submissions} />
            <Route path="/upload" component={UploadPage} />
            <Route path="/grading-results" component={GradingResults} />
            <Route path="/settings" component={Settings} />
            <Route path="/search" component={SearchPage} />
            <Route component={NotFound} />
          </Switch>
        </main>
      </div>
    </div>
  );
}

function AppContent() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);

  const { data: session, isLoading, refetch } = useQuery<{ user?: { id: string } | null }>({
    queryKey: ["/api/auth/session"],
    retry: false,
  });

  useEffect(() => {
    if (!isLoading) {
      setIsAuthenticated(!!session?.user);
    }
  }, [session, isLoading]);

  const handleLoginSuccess = () => {
    refetch();
  };

  const handleLogout = async () => {
    await apiRequest("POST", "/api/auth/logout");
    setIsAuthenticated(false);
    queryClient.clear();
  };

  if (isLoading || isAuthenticated === null) {
    return (
      <div className="min-h-[100dvh] bg-background" aria-busy="true" aria-label="Loading your workspace">
        <span className="sr-only">Loading your workspace</span>
        <div className="hidden min-h-[100dvh] md:flex">
          <div className="sidebar w-[248px] shrink-0 p-7">
            <div className="h-10 w-36 animate-pulse rounded-lg bg-sidebar-accent" />
            <div className="mt-12 space-y-3">
              {Array.from({ length: 6 }).map((_, index) => <div key={index} className="h-10 animate-pulse rounded-lg bg-sidebar-accent/70" />)}
            </div>
          </div>
          <div className="flex-1 p-8">
            <div className="h-16 animate-pulse rounded-xl bg-card" />
            <div className="mt-8 grid grid-cols-4 gap-4">
              {Array.from({ length: 4 }).map((_, index) => <div key={index} className="h-32 animate-pulse rounded-xl border border-border bg-card" />)}
            </div>
            <div className="mt-5 h-48 animate-pulse rounded-xl border border-border bg-card" />
          </div>
        </div>
        <div className="flex min-h-[100dvh] items-center justify-center md:hidden">
          <div className="h-12 w-[min(80vw,300px)] animate-pulse rounded-xl bg-card" />
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Login onLoginSuccess={handleLoginSuccess} />;
  }

  return <AuthenticatedRouter />;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Switch>
          <Route path="/student/:collegeCode/:assignmentSlug" component={StudentAssignmentPortal} />
          <Route path="/student/:collegeCode" component={StudentPortal} />
          <Route>
            <AppContent />
          </Route>
        </Switch>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
