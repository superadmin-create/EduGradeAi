import { randomUUID } from "node:crypto";
import { and, eq, sql, asc } from "drizzle-orm";
import { db } from "../db";
import { submissions, gradingResults, colleges } from "@shared/schema";

// Longer than the bounded extraction + grading calls combined. A token fences
// late workers after a timeout, instance shutdown, or lease reassignment.
export const PROCESSING_LEASE_MS = 10 * 60_000;
export const MAX_PROCESSING_ATTEMPTS = 5;

export async function claimSubmission(onlyId?: string) {
  return db.transaction(async (tx) => {
    const [candidate] = await tx.select({ id: submissions.id }).from(submissions).where(and(
      onlyId ? eq(submissions.id, onlyId) : undefined,
      sql`(
        (${submissions.processingStatus} IN ('pending', 'retry')
          AND (${submissions.processingNextAttemptAt} IS NULL OR ${submissions.processingNextAttemptAt} <= now()))
        OR (${submissions.processingStatus} = 'processing' AND
          (${submissions.processingLeaseUntil} IS NULL OR ${submissions.processingLeaseUntil} <= now()))
        OR (${submissions.processingStatus} IS NULL AND ${submissions.isGraded} = false)
      )`,
    )).orderBy(asc(submissions.processingNextAttemptAt), asc(submissions.submittedAt))
      .limit(1).for("update", { skipLocked: true });
    if (!candidate) return;
    const [claimed] = await tx.update(submissions).set({
      processingStatus: "processing",
      processingToken: randomUUID(),
      processingLeaseUntil: sql`now() + ${PROCESSING_LEASE_MS} * interval '1 millisecond'`,
      processingAttempts: sql`${submissions.processingAttempts} + 1`,
      processingError: null,
      // Legacy failures sometimes cleared needsVisionProcessing even though
      // content is only an error message. Re-extract if the original survives.
      needsVisionProcessing: sql`CASE WHEN ${submissions.processingStatus} IS NULL
        AND (trim(${submissions.content}) = '' OR ${submissions.content} ~ '^\\[(Processing|File processing|Error|Vision)')
        THEN true ELSE ${submissions.needsVisionProcessing} END`,
    }).where(eq(submissions.id, candidate.id)).returning();
    return claimed;
  });
}

function ownedClaim(id: string, token: string) {
  return and(eq(submissions.id, id), eq(submissions.processingToken, token),
    eq(submissions.processingStatus, "processing"),
    sql`${submissions.processingLeaseUntil} > now()`);
}

export async function saveExtractedContent(id: string, token: string, content: string): Promise<boolean> {
  const saved = await db.update(submissions).set({
    content, needsVisionProcessing: false,
    // Never clear rawFileData: downloads must remain available after grading.
  }).where(ownedClaim(id, token)).returning({ id: submissions.id });
  return saved.length > 0;
}

export async function retrySubmission(id: string, token: string, terminal = false): Promise<void> {
  await db.update(submissions).set({
    processingStatus: sql`CASE WHEN ${terminal} OR ${submissions.processingAttempts} >= ${MAX_PROCESSING_ATTEMPTS}
      THEN 'failed' ELSE 'retry' END`,
    processingError: terminal
      ? sql`CASE WHEN ${submissions.rawFileData} IS NULL OR ${submissions.rawFileData} = ''
          THEN 'The earlier processing attempt left no usable text or original file. Ask the student for the original and upload it again.'
          ELSE 'No readable content could be extracted. The original file is preserved for instructor review.' END`
      : sql`CASE WHEN ${submissions.processingAttempts} >= ${MAX_PROCESSING_ATTEMPTS}
        THEN 'Automatic processing stopped after repeated failures. The original file is preserved for instructor review.'
        ELSE 'Processing did not finish. The original file is preserved; temporary failures will be retried.' END`,
    processingNextAttemptAt: sql`now() + least(3600, 30 * power(2, least(${submissions.processingAttempts}, 7))) * interval '1 second'`,
    processingToken: null,
    processingLeaseUntil: null,
  }).where(ownedClaim(id, token));
}

// Explicit instructor retry only. Never reset a live claim or repeat completed
// grading. Atomic predicate protects against another instance claiming the job.
export async function restartSubmission(id: string): Promise<boolean> {
  const rows = await db.update(submissions).set({
    processingStatus: "pending", processingAttempts: 0, processingError: null,
    processingNextAttemptAt: null, processingToken: null, processingLeaseUntil: null,
    needsVisionProcessing: sql`${submissions.needsVisionProcessing} OR trim(${submissions.content}) = ''
      OR ${submissions.content} ~ '^\\[(Processing|File processing|Error|Vision)'`,
  }).where(and(eq(submissions.id, id), eq(submissions.isGraded, false),
    sql`(${submissions.processingStatus} IS DISTINCT FROM 'processing'
      OR ${submissions.processingLeaseUntil} IS NULL OR ${submissions.processingLeaseUntil} <= now())`,
  )).returning({ id: submissions.id });
  return rows.length > 0;
}

export async function deferForQuota(id: string, token: string): Promise<void> {
  await db.update(submissions).set({
    processingStatus: "retry",
    processingError: "Waiting for grading quota. The submission and original file are saved.",
    processingAttempts: sql`greatest(0, ${submissions.processingAttempts} - 1)`,
    processingNextAttemptAt: sql`now() + interval '5 minutes'`,
    processingToken: null, processingLeaseUntil: null,
  }).where(ownedClaim(id, token));
}

// Result, receipt state, and quota must commit together. If the process dies
// before commit, the next worker retries; after commit it finds a complete job.
export async function finishSubmission(
  id: string, token: string, collegeId: string,
  result?: typeof gradingResults.$inferInsert,
): Promise<"complete" | "quota" | "lost"> {
  return db.transaction(async (tx) => {
    const [receipt] = await tx.select({ id: submissions.id }).from(submissions)
      .where(ownedClaim(id, token)).for("update");
    if (!receipt) return "lost";
    const [existing] = await tx.select({ id: gradingResults.id }).from(gradingResults)
      .where(eq(gradingResults.submissionId, id)).limit(1);
    if (!existing) {
      if (!result) throw new Error("A grading result is required");
      const [college] = await tx.select().from(colleges).where(eq(colleges.id, collegeId)).for("update");
      if (!college || (college.quota !== null && college.usedQuota >= college.quota)) return "quota";
      await tx.insert(gradingResults).values({ ...result, submissionId: id });
      await tx.update(colleges).set({ usedQuota: sql`${colleges.usedQuota} + 1` }).where(eq(colleges.id, collegeId));
    }
    await tx.update(submissions).set({
      processingStatus: "complete", isGraded: true,
      processingToken: null, processingLeaseUntil: null,
      processingNextAttemptAt: null, processingError: null,
    }).where(eq(submissions.id, id));
    return "complete";
  });
}
