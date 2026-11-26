import { useEffect, useRef, useState } from "react";
import { Download, RefreshCw, Shield, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { apiRequest } from "@/lib/queryClient";
import { archiveFileName, runSubmissionBatch, type BatchFailure } from "@/lib/submission-tools";

export type BulkAction = "delete" | "regrade" | "plagiarism" | "download";
interface Row { id: string; studentName: string; fileName?: string; isGraded?: boolean }
interface Props {
  filtered: Row[];
  visible: Row[];
  selected: Set<string>;
  onSelectionChange: (ids: Set<string>) => void;
  onBusyChange: (busy: boolean) => void;
  onSuccess: (action: BulkAction, id: string, result?: any) => void;
  onFinished: () => void;
}

export default function SelectionToolbar({ filtered, visible, selected, onSelectionChange, onBusyChange, onSuccess, onFinished }: Props) {
  const [confirm, setConfirm] = useState<BulkAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const [report, setReport] = useState<{ succeeded: string[]; failed: BatchFailure[]; notAttempted: number; action: BulkAction } | null>(null);
  const stop = useRef(false);
  useEffect(() => () => { stop.current = true; }, []);
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);
  const selectedRows = filtered.filter(row => selected.has(row.id));
  const files = selectedRows.filter(row => row.fileName);
  const checkedOnPage = visible.filter(row => selected.has(row.id)).length;
  const titles = { delete: "Delete selected submissions", regrade: "Regrade selected submissions", plagiarism: "Recheck selected submissions for plagiarism", download: "Download selected files" };

  const run = async (action: BulkAction) => {
    setConfirm(null);
    const rows = action === "download" ? files : selectedRows;
    if (!rows.length) return;
    setBusy(true); onBusyChange(true); setReport(null); stop.current = false;
    setProgress({ completed: 0, total: rows.length });
    try {
      // Import ZIP support only when requested; keep regular browsing lightweight.
      const zip = action === "download" ? new (await import("jszip")).default() : null;
      let archiveBytes = 0;
      const maxArchiveBytes = 100 * 1024 * 1024;
      const result = await runSubmissionBatch(rows, async row => {
        if (action === "download" && zip) {
          if (archiveBytes >= maxArchiveBytes) throw new Error("ZIP size limit reached. Download a smaller selection.");
          const response = await fetch(`/api/submissions/${row.id}/download`, { credentials: "include" });
          if (!response.ok) {
            const error = await response.json().catch(() => ({}));
            throw new Error(error.message || `Download failed (${response.status})`);
          }
          if (Number(response.headers.get("Content-Length")) > maxArchiveBytes - archiveBytes) {
            throw new Error("File exceeds the remaining 100 MB ZIP limit. Download it individually.");
          }
          const data = await response.arrayBuffer();
          if (archiveBytes + data.byteLength > maxArchiveBytes) throw new Error("ZIP size limit reached. Download a smaller selection.");
          archiveBytes += data.byteLength;
          zip.file(archiveFileName(row), data);
        } else {
          const response = await apiRequest(action === "delete" ? "DELETE" : "POST",
            `/api/submissions/${row.id}${action === "delete" ? "" : action === "regrade" ? row.isGraded === false ? "/retry-processing" : "/regrade" : "/plagiarism-check"}`);
          const data = action === "delete" ? undefined : await response.json();
          onSuccess(action, row.id, data);
        }
      }, completed => setProgress({ completed, total: rows.length }), () => stop.current);
      if (zip && result.succeeded.length) {
        const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url; anchor.download = "selected-submissions.zip";
        document.body.appendChild(anchor); anchor.click(); anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
      setReport({ ...result, action });
      // Failed or stopped rows stay selected for an explicit retry.
      if (action !== "download") {
        const remaining = new Set(selected);
        result.succeeded.forEach(id => remaining.delete(id));
        onSelectionChange(remaining);
      }
    } catch (error) {
      setReport({ action, succeeded: [], failed: [{ id: "batch", name: "Batch action", message: error instanceof Error ? error.message : "Unable to finish this action" }], notAttempted: rows.length });
    } finally {
      setBusy(false); onBusyChange(false); onFinished();
    }
  };

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4" aria-label="Select submissions and bulk actions">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex cursor-pointer items-center gap-2">
            <Checkbox aria-label="Select this page" disabled={busy || !visible.length}
              checked={checkedOnPage === visible.length && visible.length > 0 ? true : checkedOnPage ? "indeterminate" : false}
              onCheckedChange={checked => {
                const next = new Set(selected);
                visible.forEach(row => checked ? next.add(row.id) : next.delete(row.id));
                onSelectionChange(next);
              }} />
            Select page
          </label>
          <span className="font-semibold" aria-live="polite">{selectedRows.length.toLocaleString()} selected</span>
          <Button variant="link" size="sm" disabled={busy || !filtered.length} onClick={() => onSelectionChange(new Set(filtered.map(row => row.id)))}>
            Select all {filtered.length.toLocaleString()} matching
          </Button>
          {selectedRows.length > 0 && <Button variant="ghost" size="sm" disabled={busy} onClick={() => onSelectionChange(new Set())}><X className="mr-1 h-3 w-3" />Clear</Button>}
        </div>
        {selectedRows.length > 0 && <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={busy || !files.length} onClick={() => run("download")}><Download className="mr-2 h-4 w-4" />Download ZIP ({files.length})</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirm("regrade")}><RefreshCw className="mr-2 h-4 w-4" />Grade / retry</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirm("plagiarism")}><Shield className="mr-2 h-4 w-4" />Recheck plagiarism</Button>
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => setConfirm("delete")}><Trash2 className="mr-2 h-4 w-4" />Delete</Button>
        </div>}
      </div>
      {selectedRows.length > files.length && <p className="text-xs text-muted-foreground">ZIP downloads include only submissions with attached files. Maximum 100 MB per ZIP.</p>}
      {busy && <div className="flex flex-wrap items-center justify-between gap-2 text-sm" role="status">
        <span>Processing {progress.completed} of {progress.total}. Keep this page open. Each item is processed separately.</span>
        <Button size="sm" variant="outline" onClick={() => { stop.current = true; }}>Stop after current item</Button>
      </div>}
      {report && <div role="status" className="space-y-2 text-sm">
        <p>{titles[report.action]}: {report.succeeded.length} {report.action === "download" ? "files included in ZIP" : "completed"}, {report.failed.length} failed{report.notAttempted ? `, ${report.notAttempted} not attempted` : ""}.</p>
        {report.action === "regrade" && <p className="text-muted-foreground">For pending submissions, completion here means the retry request was accepted. Grading runs in the background; check each submission’s status.</p>}
        {report.failed.length > 0 && <details className="text-destructive"><summary className="cursor-pointer">View failures before retrying</summary>
          <ul className="max-h-40 list-inside list-disc overflow-auto pt-2">{report.failed.map(failure => <li key={failure.id}>{failure.name}: {failure.message}</li>)}</ul>
        </details>}
      </div>}
      <AlertDialog open={confirm !== null} onOpenChange={open => { if (!open) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm ? titles[confirm] : "Confirm action"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "delete"
                ? `Permanently delete ${selectedRows.length} submissions, their files, grades and check results? This cannot be undone.`
                : confirm === "regrade"
                  ? `Grade or retry ${selectedRows.length} submissions? Pending work will be queued for processing. Already graded work will be regraded, using grading quota and replacing its previous grade. This may take several minutes.`
                  : `Run a new plagiarism check on ${selectedRows.length} submissions? This may take several minutes.`}
              {" "}Actions run individually; failed items will be listed and stay selected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className={confirm === "delete" ? "bg-destructive text-destructive-foreground" : ""} onClick={() => { if (confirm) void run(confirm); }}>
              {confirm === "delete" ? "Permanently delete" : "Start checks"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
