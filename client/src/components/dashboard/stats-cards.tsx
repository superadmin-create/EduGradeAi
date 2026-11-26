import { useQuery } from "@tanstack/react-query";
import { FileText, Clock3, Users, TrendingUp, Target, ArrowUpRight, RefreshCw } from "lucide-react";
import { useLocation } from "wouter";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import type { LucideIcon } from "lucide-react";

interface StatCard {
  label: string;
  value: string;
  detail: string;
  icon: LucideIcon;
  navigateTo: string;
}

interface StatsData {
  totalAssignments: number;
  pendingGrading: number;
  totalStudents: number;
  averageGrade: number;
  quotaUsed: number;
  quotaTotal: number | null;
}

export default function StatsCards() {
  const [, setLocation] = useLocation();
  const { data: stats, isLoading, isError, refetch, isFetching } = useQuery<StatsData>({
    queryKey: ["/api/stats"],
  });

  if (isLoading) {
    return (
      <section aria-label="Workspace summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="stat-card animate-pulse rounded-xl p-5" aria-hidden="true">
            <div className="flex justify-between">
              <div className="space-y-3">
                <div className="h-3 w-24 rounded bg-muted" />
                <div className="h-8 w-16 rounded bg-muted" />
                <div className="h-3 w-32 rounded bg-muted" />
              </div>
              <div className="h-10 w-10 rounded-lg bg-muted" />
            </div>
          </div>
        ))}
      </section>
    );
  }

  if (isError || !stats) {
    return (
      <section className="flex flex-col items-start justify-between gap-4 rounded-xl border border-destructive/25 bg-card p-5 sm:flex-row sm:items-center" role="alert">
        <div>
          <h3 className="font-semibold text-foreground">Workspace summary is unavailable</h3>
          <p className="mt-1 text-sm text-muted-foreground">Your assignments and submissions are safe. Try loading these figures again.</p>
        </div>
        <Button variant="outline" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
          Retry
        </Button>
      </section>
    );
  }

  const cards: StatCard[] = [
    { label: "Total Assignments", value: stats.totalAssignments.toLocaleString(), detail: "Created in your workspace", icon: FileText, navigateTo: "/assignments" },
    { label: "Pending Grading", value: stats.pendingGrading.toLocaleString(), detail: stats.pendingGrading ? "Submissions awaiting review" : "Nothing waiting for review", icon: Clock3, navigateTo: "/submissions?status=pending" },
    { label: "Students", value: stats.totalStudents.toLocaleString(), detail: "Across your submissions", icon: Users, navigateTo: "/search" },
    { label: "Avg. Grade", value: `${stats.averageGrade ?? 0}%`, detail: "Across graded submissions", icon: TrendingUp, navigateTo: "/grading-results" },
  ];

  const quotaTotal = stats.quotaTotal;
  const quotaLimited = quotaTotal !== null;
  const quotaPercent = quotaTotal !== null && quotaTotal > 0
    ? Math.min(100, Math.round((stats.quotaUsed / quotaTotal) * 100))
    : quotaTotal === 0 && stats.quotaUsed > 0 ? 100 : 0;
  const quotaRemaining = quotaTotal !== null ? Math.max(0, quotaTotal - stats.quotaUsed) : null;

  return (
    <section aria-label="Workspace summary" className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(({ label, value, detail, icon: Icon, navigateTo }) => (
          <button
            key={label}
            type="button"
            className="stat-card group rounded-xl p-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            data-testid={`stat-card-${label.toLowerCase().replace(/\s+/g, '-')}`}
            onClick={() => setLocation(navigateTo)}
            aria-label={`${label}: ${value}. ${detail}. Open ${navigateTo === "/search" ? "student search" : label.toLowerCase()}.`}
          >
            <span className="flex items-start justify-between gap-3">
              <span>
                <span className="block text-[12px] font-semibold tracking-wide text-muted-foreground">{label}</span>
                <span className="mt-2 block font-display text-[30px] font-bold leading-none tracking-tight text-foreground">{value}</span>
              </span>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary transition-transform group-hover:-translate-y-0.5">
                <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
            </span>
            <span className="mt-4 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>{detail}</span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-70" aria-hidden="true" />
            </span>
          </button>
        ))}
      </div>

      <div className="stat-card rounded-xl p-5 sm:px-6" data-testid="quota-card">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
              <Target className="h-[18px] w-[18px]" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-foreground">Grading quota</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {quotaLimited ? `${quotaRemaining!.toLocaleString()} gradings remaining this period` : "No grading limit is set for your workspace"}
              </p>
            </div>
          </div>
          <p className="text-sm font-semibold text-foreground sm:text-right">
            <span className="font-display text-xl">{stats.quotaUsed.toLocaleString()}</span>
            {quotaLimited ? <span className="ml-1 text-muted-foreground">/ {stats.quotaTotal!.toLocaleString()} used</span> : <span className="ml-1 text-muted-foreground">used</span>}
          </p>
        </div>
        {quotaLimited && (
          <div className="mt-4">
            <Progress
              value={quotaPercent}
              aria-label={`${quotaPercent}% of grading quota used`}
              className={`h-2 ${quotaPercent > 90 ? "[&>div]:bg-destructive" : quotaPercent > 70 ? "[&>div]:bg-amber-500" : "[&>div]:bg-accent"}`}
            />
            <p className={`mt-2 text-[11px] ${quotaPercent > 90 ? "text-destructive" : quotaPercent > 70 ? "text-amber-700" : "text-muted-foreground"}`}>
              {quotaPercent}% of quota used{quotaPercent > 90 ? " · Contact your administrator if you need more capacity." : ""}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
