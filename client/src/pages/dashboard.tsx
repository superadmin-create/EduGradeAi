import StatsCards from "@/components/dashboard/stats-cards";
import AssignmentUpload from "@/components/dashboard/assignment-upload";
import RecentAssignments from "@/components/dashboard/recent-assignments";
import GradingStatus from "@/components/dashboard/grading-status";
import BatchUpload from "@/components/dashboard/batch-upload";

export default function Dashboard() {
  return (
    <div className="space-y-6">
      <StatsCards />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
        <AssignmentUpload />
        <GradingStatus />
      </div>

      <RecentAssignments />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <BatchUpload />
      </div>
    </div>
  );
}
