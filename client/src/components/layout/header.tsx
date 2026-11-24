import { useLocation, Link } from "wouter";
import { LogOut, Menu, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const pageConfig: Record<string, { title: string; subtitle: string }> = {
  "/": { title: "Overview", subtitle: "Your grading workspace, at a glance." },
  "/assignments": { title: "Assignments", subtitle: "Create, organize, and share coursework." },
  "/submissions": { title: "Submissions", subtitle: "Browse and manage student work." },
  "/upload": { title: "Upload work", subtitle: "Add submissions for grading." },
  "/grading-results": { title: "Grading results", subtitle: "Review AI-assisted grading outcomes." },
  "/search": { title: "Find students", subtitle: "Search by student name, roll number, or email." },
  "/settings": { title: "Settings", subtitle: "Manage your student portal and sharing links." },
};

interface SessionData {
  user: { id: string; name: string; role: string } | null;
  college: { id: string; name: string; code: string; quota: number | null; usedQuota: number } | null;
}

interface HeaderProps {
  onMenuClick: () => void;
}

export default function Header({ onMenuClick }: HeaderProps) {
  const [location] = useLocation();
  const { toast } = useToast();
  const config = pageConfig[location] || pageConfig["/"];
  const { data: session } = useQuery<SessionData>({ queryKey: ["/api/auth/session"] });

  const logoutMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", "/api/auth/logout");
    },
    onSuccess: () => {
      queryClient.clear();
      window.location.reload();
    },
    onError: () => {
      toast({ title: "Could not sign out", description: "Please try again.", variant: "destructive" });
    },
  });

  const user = session?.user;
  const college = session?.college;
  const initials = user?.name?.split(" ").map((part) => part[0]).join("").toUpperCase() || "?";
  const quotaPercent = college?.quota ? Math.min(100, (college.usedQuota / college.quota) * 100) : 0;

  return (
    <header className="sticky top-0 z-20 border-b border-border/80 bg-card/95 px-4 py-3 backdrop-blur-sm sm:px-6 sm:py-4 lg:px-8">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon" aria-label="Open navigation menu" onClick={onMenuClick} className="shrink-0 md:hidden">
            <Menu className="h-5 w-5" />
          </Button>
          <div className="min-w-0">
            <p className="mb-0.5 hidden text-[10px] font-bold uppercase tracking-[0.16em] text-accent sm:block">FACULTY WORKSPACE</p>
            <h2 className="truncate font-display text-lg font-bold tracking-tight text-foreground sm:text-[21px]">{config.title}</h2>
            <p className="hidden truncate text-[13px] text-muted-foreground sm:block">{config.subtitle}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          {college && (
            <div className="hidden min-w-[150px] rounded-lg border border-border/80 bg-background px-3 py-2 lg:block">
              <div className="mb-1 flex items-center justify-between gap-3 text-[11px]">
                <span className="text-muted-foreground">Grading quota</span>
                <span className="font-semibold text-foreground">
                  {college.quota === null ? "Unlimited" : `${college.usedQuota.toLocaleString()} / ${college.quota.toLocaleString()}`}
                </span>
              </div>
              {college.quota !== null && (
                <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-label={`${Math.round(quotaPercent)}% of grading quota used`}>
                  <div className={`h-full rounded-full transition-[width] duration-300 ${quotaPercent > 90 ? "bg-destructive" : quotaPercent > 70 ? "bg-amber-500" : "bg-accent"}`} style={{ width: `${quotaPercent}%` }} />
                </div>
              )}
            </div>
          )}
          <Button asChild variant="ghost" size="icon" className="text-muted-foreground" aria-label="Find students">
            <Link href="/search"><Search className="h-[18px] w-[18px]" /></Link>
          </Button>
          <div className="hidden h-8 w-px bg-border sm:block" />
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <div className="hidden min-w-0 text-right sm:block">
              <p className="max-w-[170px] truncate text-[13px] font-semibold text-foreground" data-testid="text-username">{user?.name || "User"}</p>
              <p className="max-w-[170px] truncate text-[11px] text-muted-foreground" data-testid="text-college">{college?.name || ""}</p>
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground ring-2 ring-background sm:h-10 sm:w-10">
              {initials}
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Sign out"
              onClick={() => logoutMutation.mutate()}
              disabled={logoutMutation.isPending}
              className="text-muted-foreground hover:text-foreground"
              data-testid="button-logout"
            >
              <LogOut className="h-[18px] w-[18px]" />
            </Button>
          </div>
        </div>
      </div>
    </header>
  );
}
