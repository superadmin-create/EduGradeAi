import { storage } from "../storage";
import { processUploadedFile, sanitizeExtractedText } from "./fileProcessor";
import { gradeAssignment } from "./openai";
import { checkCrossAssignmentSimilarity } from "./crossSimilarityService";
import * as queue from "./submissionQueue";

// Dependencies are injectable so crash/retry tests never call paid AI services.
const defaults = { storage, processUploadedFile, gradeAssignment, checkCrossAssignmentSimilarity, ...queue };
export type ProcessorDependencies = typeof defaults;

export async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Submission processing timed out")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function hasReadableContent(content: string): boolean {
  return !!content.replace(/---\s*(Page|Slide)\s*\d+\s*---/g, "").trim()
    && !/^\[(Processing|File processing|Error|Vision|Image file uploaded|PowerPoint presentation|Note: This is a PowerPoint)/.test(content.trim());
}

export async function processNextSubmission(
  deps: ProcessorDependencies = defaults,
  onlyId?: string,
  timeouts = { extraction: 5 * 60_000, grading: 90_000 },
): Promise<boolean> {
  const submission = await deps.claimSubmission(onlyId);
  if (!submission?.processingToken) return false;
  const token = submission.processingToken;
  let stage = "loading submission";
  try {
    let content = submission.content;
    if (submission.needsVisionProcessing) {
      if (!submission.rawFileData || !submission.fileMimeType) {
        await deps.retrySubmission(submission.id, token, true);
        return true;
      }
      // Everything, including "fast" image extraction, happens AFTER receipt.
      stage = "extracting text";
      const extracted = await withTimeout(deps.processUploadedFile(
        Buffer.from(submission.rawFileData, "base64"), submission.fileName || "file",
        submission.fileMimeType, false,
      ), timeouts.extraction);
      content = sanitizeExtractedText(extracted.content);
      if (!hasReadableContent(content)) {
        // Some extractors return empty text when their upstream service fails.
        // Keep the same bounded retry policy instead of failing on first try.
        await deps.retrySubmission(submission.id, token);
        return true;
      }
      stage = "saving extracted text";
      if (!await deps.saveExtractedContent(submission.id, token, content)) return true;
    }
    if (!hasReadableContent(content)) {
      await deps.retrySubmission(submission.id, token, true);
      return true;
    }

    stage = "loading grading context";
    const assignment = await deps.storage.getAssignment(submission.assignmentId);
    if (!assignment) throw new Error("Assignment not found");
    const user = await deps.storage.getUser(assignment.userId);
    const college = user?.collegeId ? await deps.storage.getCollege(user.collegeId) : undefined;
    if (!college) throw new Error("College not found");
    const existing = await deps.storage.getGradingResult(submission.id);
    if (existing) {
      await deps.finishSubmission(submission.id, token, college.id);
      return true;
    }
    if (college.quota !== null && college.usedQuota >= college.quota) {
      await deps.deferForQuota(submission.id, token);
      return true;
    }
    stage = "grading";
    const graded = await withTimeout(deps.gradeAssignment({
      caseStudyContent: assignment.caseStudyContent, studentResponse: content,
      maxPoints: assignment.maxPoints, assignmentTitle: assignment.title,
    }), timeouts.grading);
    stage = "saving grade";
    const outcome = await deps.finishSubmission(submission.id, token, college.id, {
      submissionId: submission.id, aiAnalysis: graded,
      finalScore: Math.round(graded.score), maxScore: Math.round(graded.maxScore),
      percentage: Math.round(graded.percentage), feedback: graded.feedback,
    });
    if (outcome === "quota") await deps.deferForQuota(submission.id, token);
    if (outcome === "complete") {
      deps.checkCrossAssignmentSimilarity(submission.id, college.id).catch(() => {});
    }
  } catch (error) {
    // Do not overwrite extracted content or destroy originals on failure.
    console.error("Submission processing failed", {
      submissionId: submission.id, stage, name: (error as Error).name,
      code: (error as Error & { code?: string }).code,
    });
    await deps.retrySubmission(submission.id, token);
  }
  return true;
}

let running = false;
export async function processPendingSubmissions(): Promise<void> {
  if (running) return;
  running = true;
  try {
    // Bound each drain; subsequent ticks continue from persisted state.
    for (let i = 0; i < 10; i++) {
      if (!await processNextSubmission()) break;
    }
  } catch (error) {
    console.error("Submission queue unavailable", { name: (error as Error).name });
  } finally {
    running = false;
  }
}

// Kept for callers that previously requested a Vision-only processing cycle.
export const processVisionSubmissions = processPendingSubmissions;

let started = false;
export function startBackgroundProcessor(): void {
  if (started) return;
  started = true;
  // Database state, not these timers, is the queue. Autoscale can terminate an
  // instance at any point; startup on the next active instance reclaims leases.
  void processPendingSubmissions();
  setInterval(() => void processPendingSubmissions(), 15_000).unref();
}

export function wakeSubmissionProcessor(): void {
  // Receipt correctness never depends on this best-effort, in-process nudge.
  setImmediate(() => void processPendingSubmissions());
}
