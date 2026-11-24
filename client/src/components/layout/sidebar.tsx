import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { cn } from "@/lib/utils";
import {
  GraduationCap,
  LayoutDashboard,
  Upload,
  FileText,
  Users,
  BarChart3,
  Settings,
  Search,
  ArrowUpRight,
} from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

const navigationItems = [
  { href: "/", label: "Overview", testId: "dashboard", icon: LayoutDashboard },
  { href: "/assignments", label: "Assignments", testId: "assignments", icon: FileText },
  { href: "/upload", label: "Upload work", testId: "upload-submission", icon: Upload },
  { href: "/submissions", label: "Submissions", testId: "student-submissions", icon: Users },
  { href: "/search", label: "Find students", testId: "search-students", icon: Search },
  { href: "/grading-results", label: "Grading results", testId: "grading-results", icon: BarChart3 },
  { href: "/settings", label: "Settings", testId: "settings", icon: Settings },
];

interface SidebarProps {
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
}

function Brand() {
  return (
    <div className="flex items-center gap-3 px-6 py-7">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sidebar-primary text-sidebar-primary-foreground shadow-sm">
        <GraduationCap className="h-5 w-5" aria-hidden="true" />
      </div>
      <div>
        <h1 className="font-display text-[15px] font-extrabold tracking-tight text-white">AI Grader</h1>
        <p className="mt-0.5 text-[11px] tracking-wide text-sidebar-foreground/70">FACULTY WORKSPACE</p>
      </div>
    </div>
  );
}

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  const [location] = useLocation();
  return (
    <nav aria-label="Main navigation" className="px-3 pb-5">
      <p className="mb-2 px-3 pt-2 text-[10px] font-bold uppercase tracking-[0.16em] text-sidebar-foreground/50">Workspace</p>
      <div className="space-y-1">
        {navigationItems.map(({ href, label, testId, icon: Icon }) => {
          const active = location === href || (href !== "/" && location.startsWith(`${href}/`));
          return (
            <Link
              key={href}
              href={href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "navigation-item group flex min-h-11 items-center gap-3 rounded-lg px-3 text-[13px] font-medium",
                active && "active"
              )}
              data-testid={`nav-${testId}`}
            >
              <Icon className={cn("h-[17px] w-[17px] shrink-0 opacity-75", active && "opacity-100")} aria-hidden="true" />
              <span className="flex-1">{label}</span>
              {active && <span className="h-1.5 w-1.5 rounded-full bg-sidebar-primary" aria-hidden="true" />}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export default function Sidebar({ mobileOpen, onMobileOpenChange }: SidebarProps) {
  const [location] = useLocation();
  useEffect(() => {
    onMobileOpenChange(false);
  }, [location, onMobileOpenChange]);

  return (
    <>
      <aside className="sidebar hidden h-[100dvh] w-[248px] shrink-0 flex-col overflow-y-auto border-r border-sidebar-border md:flex">
        <Brand />
        <Navigation />
        <div className="mt-auto border-t border-sidebar-border px-6 py-5">
          <div className="flex items-center justify-between text-[11px] text-sidebar-foreground/55">
            <span>ACADEMIC TOOLS</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <p className="mt-2 text-xs leading-relaxed text-sidebar-foreground/75">A clear view of every assignment, submission, and grade.</p>
        </div>
      </aside>
      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent side="left" className="sidebar w-[min(84vw,300px)] overflow-y-auto border-sidebar-border p-0 text-sidebar-foreground sm:max-w-[300px]">
          <SheetHeader className="sr-only">
            <SheetTitle>AI Grader navigation</SheetTitle>
            <SheetDescription>Navigate your faculty workspace.</SheetDescription>
          </SheetHeader>
          <Brand />
          <Navigation onNavigate={() => onMobileOpenChange(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}
