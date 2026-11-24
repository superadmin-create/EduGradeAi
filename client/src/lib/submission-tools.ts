export type SubmissionSort = "newest" | "oldest" | "student";

export function sortSubmissions<T extends { id: string; submittedAt: string; studentName: string }>(
  rows: T[], order: SubmissionSort,
): T[] {
  const timestamp = (value: string) => {
    const time = Date.parse(value);
    return Number.isFinite(time) ? time : 0;
  };
  return [...rows].sort((a, b) => {
    const comparison = order === "student"
      ? a.studentName.localeCompare(b.studentName)
      : (timestamp(a.submittedAt) - timestamp(b.submittedAt)) * (order === "newest" ? -1 : 1);
    return comparison || a.id.localeCompare(b.id);
  });
}

export interface BatchFailure { id: string; name: string; message: string }
export async function runSubmissionBatch<T extends { id: string; studentName: string }>(
  rows: T[],
  perform: (row: T) => Promise<void>,
  onProgress: (completed: number) => void,
  shouldStop: () => boolean = () => false,
) {
  const succeeded: string[] = [];
  const failed: BatchFailure[] = [];
  for (const row of rows) {
    if (shouldStop()) break;
    try {
      await perform(row);
      succeeded.push(row.id);
    } catch (error) {
      failed.push({ id: row.id, name: row.studentName, message: error instanceof Error ? error.message : "Request failed" });
    }
    onProgress(succeeded.length + failed.length);
  }
  return { succeeded, failed, notAttempted: rows.length - succeeded.length - failed.length };
}

export function archiveFileName(row: { id: string; studentName: string; fileName?: string }) {
  const safe = (value: string) => value.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/^\.+/, "_").slice(0, 140);
  return `${safe(row.studentName)}_${safe(row.id)}/${safe(row.fileName || "submission")}`;
}
