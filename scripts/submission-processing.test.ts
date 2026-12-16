import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fork } from "node:child_process";
import { once } from "node:events";
import { test, before, after } from "node:test";
import express from "express";
import { eq } from "drizzle-orm";
import { db } from "../server/db";
import { storage } from "../server/storage";
import { assignments, colleges, users, submissions, gradingResults } from "../shared/schema";
import { registerRoutes } from "../server/routes";
import { requestErrorHandler } from "../server/http-error-handler";
import { processNextSubmission, type ProcessorDependencies } from "../server/services/backgroundProcessor";
import * as queue from "../server/services/submissionQueue";
import { processUploadedFile } from "../server/services/fileProcessor";

const original = Buffer.from("Original uploaded bytes, preserved exactly");
const graded = {
  grade: "A", score: 90, maxScore: 100, percentage: 90,
  feedback: "Fixture feedback", improvements: [], reasoning: "Fixture reasoning",
};
let collegeId: string, userId: string, assignmentId: string, base: string;
let server: Awaited<ReturnType<typeof registerRoutes>>;
const code = `QUEUE_${randomUUID()}`;
const email = "durability-test@example.invalid";
let wakes = 0, emails = 0;
let authCookie: string;
const fixturePassword = randomUUID();
const assignmentIds: string[] = [];

function deps(overrides: Partial<ProcessorDependencies> = {}): ProcessorDependencies {
  return {
    storage, ...queue,
    processUploadedFile: async () => ({
      id: "fixture", originalName: "answer.png", content: "A readable student answer",
      size: original.length, type: "image/png",
    }),
    gradeAssignment: async () => graded,
    checkCrossAssignmentSimilarity: async () => undefined,
    ...overrides,
  };
}

async function receipt() {
  return (await storage.createPublicSubmission({
    assignmentId, studentName: "Durability test", studentId: "fixture",
    studentEmail: `${randomUUID()}@example.invalid`, content: "[Processing file...]",
    rawFileData: original.toString("base64"), fileName: "answer.png", fileMimeType: "image/png",
  }, true)).submission;
}

async function readyAgain(id: string) {
  await storage.updateSubmission(id, { processingNextAttemptAt: new Date(0) });
}

before(async () => {
  const college = await storage.createCollege({ name: "Disposable durability fixture", code, quota: null });
  collegeId = college.id;
  const user = await storage.createUser({
    username: "fixture", password: fixturePassword, name: "Fixture", collegeId,
  });
  userId = user.id;
  const assignment = await storage.createAssignment({
    title: `Durability ${randomUUID()}`, userId, caseStudyContent: "Fixture prompt",
    allowedEmails: [email],
  });
  assignmentId = assignment.id;
  assignmentIds.push(assignmentId);
  const app = express();
  app.use(express.json());
  server = await registerRoutes(app, {
    wakeSubmissionProcessor: () => { wakes++; },
    sendSubmissionConfirmationEmail: async () => { emails++; return true; },
  });
  app.use(requestErrorHandler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const login = await fetch(`${base}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ collegeCode: code, username: "fixture", password: fixturePassword }),
  });
  assert.equal(login.status, 200);
  authCookie = login.headers.get("set-cookie")!.split(";")[0];
});

after(async () => {
  server?.closeAllConnections();
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  for (const id of assignmentIds) await storage.deleteAssignment(id);
  if (userId) await db.delete(users).where(eq(users.id, userId));
  if (collegeId) await db.delete(colleges).where(eq(colleges.id, collegeId));
  // Drizzle's websocket pool is intentionally long-lived in the app.
  await db.$client.end();
});

function form(studentEmail = email, fileName = "answer.pdf", type = "application/pdf") {
  const data = new FormData();
  data.set("studentName", "Durability test");
  data.set("studentId", "fixture");
  data.set("studentEmail", studentEmail);
  data.set("file", new Blob([original], { type }), fileName);
  return data;
}
const uploadUrl = () => `${base}/api/public/${code}/assignments/${assignmentId}/submit`;

test("public receipt is saved before slow extraction; retries preserve one original", async () => {
  const response = await fetch(uploadUrl(), { method: "POST", body: form(` ${email.toUpperCase()} `) });
  assert.equal(response.status, 201);
  const received = await response.json();
  const saved = await storage.getSubmission(received.submissionId);
  assert.equal(saved?.processingStatus, "pending");
  assert.equal(saved?.rawFileData, original.toString("base64"));
  assert.equal(saved?.needsVisionProcessing, true);
  assert.equal(wakes, 1);
  assert.equal(emails, 1);
  const downloadBefore = await fetch(`${base}/api/submissions/${saved!.id}/download`, {
    headers: { Cookie: authCookie },
  });
  assert.equal(downloadBefore.status, 200);
  assert.equal(downloadBefore.headers.get("content-type"), "application/pdf");
  assert.deepEqual(Buffer.from(await downloadBefore.arrayBuffer()), original);
  const manualGrade = await fetch(`${base}/api/submissions/${saved!.id}/grade`, {
    method: "POST", headers: { Cookie: authCookie },
  });
  assert.equal(manualGrade.status, 409);
  const batchGrade = await fetch(`${base}/api/assignments/${assignmentId}/grade-all`, {
    method: "POST", headers: { Cookie: authCookie },
  });
  assert.equal((await batchGrade.json()).graded, 0);

  let release!: (value: any) => void;
  let started!: () => void;
  const extracting = new Promise<void>((resolve) => { started = resolve; });
  const heldExtraction = new Promise<any>((resolve) => { release = resolve; });
  let gradeCalls = 0;
  const worker = processNextSubmission(deps({
    processUploadedFile: async (buffer) => {
      assert.deepEqual(buffer, original);
      started();
      return heldExtraction;
    },
    gradeAssignment: async () => { gradeCalls++; return graded; },
  }), saved!.id);
  await extracting;
  assert.equal(gradeCalls, 0);
  const checks = await fetch(`${base}/api/public/${code}/assignments/${assignmentId}/check-email?email=${email}`);
  assert.equal((await checks.json()).alreadySubmitted, true);
  const retries = await Promise.all(Array.from({ length: 3 }, () =>
    fetch(uploadUrl(), { method: "POST", body: form() })));
  assert.ok(retries.every((response) => response.status === 409));
  assert.equal((await storage.getSubmissions(assignmentId)).length, 1);
  release({ content: "Extracted answer after slow image service" });
  await worker;
  const completed = await storage.getSubmission(saved!.id);
  assert.equal(completed?.processingStatus, "complete");
  assert.equal(completed?.rawFileData, saved?.rawFileData);
  assert.equal(gradeCalls, 1);
  const downloadAfter = await fetch(`${base}/api/submissions/${saved!.id}/download`, {
    headers: { Cookie: authCookie },
  });
  assert.equal(downloadAfter.status, 200);
  assert.deepEqual(Buffer.from(await downloadAfter.arrayBuffer()), original);
});

test("inactive assignments, denied emails, and invalid files never create receipts", async () => {
  await storage.updateAssignment(assignmentId, { isActive: false });
  assert.equal((await fetch(uploadUrl(), { method: "POST", body: form() })).status, 410);
  await storage.updateAssignment(assignmentId, { isActive: true });
  assert.equal((await fetch(uploadUrl(), { method: "POST", body: form("denied@example.invalid") })).status, 403);
  // A fresh, allowed email avoids the existing-receipt rejection.
  const freshEmail = "fresh@example.invalid";
  await storage.updateAssignment(assignmentId, { allowedEmails: [email, freshEmail] });
  assert.equal((await fetch(uploadUrl(), {
    method: "POST", body: form(freshEmail, "bad.exe", "application/x-executable"),
  })).status, 400);
  assert.equal(await storage.getSubmissionByAssignmentAndEmail(assignmentId, freshEmail), undefined);
});

test("simultaneous new uploads atomically create one pending receipt with original bytes", async () => {
  const data = {
    assignmentId, studentName: "Race fixture", studentId: "fixture",
    studentEmail: `race-${randomUUID()}@example.invalid`, content: "[Processing file...]",
    rawFileData: original.toString("base64"), fileMimeType: "image/png", fileName: "answer.png",
  };
  const responses = await Promise.all(Array.from({ length: 5 }, () => storage.createPublicSubmission(data, true)));
  assert.equal(responses.filter((result) => result.created).length, 1);
  assert.equal(new Set(responses.map((result) => result.submission.id)).size, 1);
  assert.equal(responses[0].submission.processingStatus, "pending");
  assert.equal(responses[0].submission.rawFileData, data.rawFileData);
});

test("multiple worker instances cannot own the same active lease", async () => {
  const saved = await receipt();
  const claims = await Promise.all(Array.from({ length: 5 }, () => queue.claimSubmission(saved.id)));
  assert.equal(claims.filter(Boolean).length, 1);
});

test("the instructor Grade endpoint rejects pending and extracting files without results or quota charges", async () => {
  const saved = await receipt();
  const before = (await storage.getCollege(collegeId))!.usedQuota;
  async function assertRegradeRejected() {
    const response = await fetch(`${base}/api/submissions/${saved.id}/regrade`, {
      method: "POST", headers: { Cookie: authCookie },
    });
    assert.equal(response.status, 409);
    assert.match((await response.json()).message, /still being processed/);
    assert.equal(await storage.getGradingResult(saved.id), undefined);
    assert.equal((await storage.getCollege(collegeId))!.usedQuota, before);
    assert.equal((await storage.getSubmission(saved.id))?.isGraded, false);
  }
  // Pending receipt, before any worker has extracted the file.
  await assertRegradeRejected();

  let release!: (value: any) => void;
  let started!: () => void;
  const extracting = new Promise<void>((resolve) => { started = resolve; });
  const held = new Promise<any>((resolve) => { release = resolve; });
  let gradingCalls = 0;
  const worker = processNextSubmission(deps({
    processUploadedFile: async () => { started(); return held; },
    gradeAssignment: async (request) => {
      gradingCalls++;
      assert.equal(request.studentResponse, "Actual extracted answer, not the receipt placeholder");
      return graded;
    },
  }), saved.id);
  await extracting;
  try {
    assert.equal((await storage.getSubmission(saved.id))?.processingStatus, "processing");
    await assertRegradeRejected();
    assert.equal(gradingCalls, 0);
  } finally {
    release({ content: "Actual extracted answer, not the receipt placeholder" });
    await worker;
  }
  assert.equal(gradingCalls, 1);
  assert.equal((await storage.getSubmission(saved.id))?.processingStatus, "complete");
  assert.equal((await storage.getGradingResult(saved.id))?.finalScore, 90);
  assert.equal((await storage.getCollege(collegeId))!.usedQuota, before + 1);
  const results = await db.select().from(gradingResults).where(eq(gradingResults.submissionId, saved.id));
  assert.equal(results.length, 1);
});

for (const stage of ["extraction", "checkpoint"]) {
  test(`a killed process resumes ${stage} safely from the database`, async () => {
    const saved = await receipt();
    const child = fork("scripts/submission-worker-fixture.ts", [saved.id, stage], {
      execArgv: ["--import", "tsx"], stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    try {
      await Promise.race([
        once(child, "message"),
        once(child, "exit").then(() => { throw new Error("Crash-test child exited before claiming"); }),
        new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error("Child claim timed out")), 15_000); timer.unref(); }),
      ]);
      const interrupted = await storage.getSubmission(saved.id);
      assert.equal(interrupted?.processingStatus, "processing");
      const exited = once(child, "exit");
      child.kill("SIGKILL");
      await exited;
      assert.equal(await queue.claimSubmission(saved.id), undefined);
      await storage.updateSubmission(saved.id, { processingLeaseUntil: new Date(0) });
      let extracts = 0;
      await processNextSubmission(deps({
        processUploadedFile: async (...args) => {
          extracts++;
          return deps().processUploadedFile(...args);
        },
      }), saved.id);
      assert.equal(extracts, stage === "checkpoint" ? 0 : 1);
      const recovered = await storage.getSubmission(saved.id);
      assert.equal(recovered?.processingStatus, "complete");
      assert.equal(recovered?.rawFileData, saved.rawFileData);
      assert.equal(await queue.saveExtractedContent(saved.id, interrupted!.processingToken!, "stale"), false);
      assert.equal(await queue.finishSubmission(saved.id, interrupted!.processingToken!, collegeId, {
        submissionId: saved.id, aiAnalysis: graded, finalScore: 1, maxScore: 100, percentage: 1, feedback: "stale",
      }), "lost");
      assert.equal((await storage.getSubmission(saved.id))?.content, recovered?.content);
    } finally {
      if (!child.killed) child.kill("SIGKILL");
    }
  });
}

test("timed-out extraction retries without a late result overwriting the receipt", async () => {
  const saved = await receipt();
  let release!: (value: any) => void;
  await processNextSubmission(deps({
    processUploadedFile: () => new Promise((resolve) => { release = resolve; }),
    gradeAssignment: async () => { assert.fail("Never grade extraction placeholders"); },
  }), saved.id, { extraction: 10, grading: 10 });
  assert.equal((await storage.getSubmission(saved.id))?.processingStatus, "retry");
  await readyAgain(saved.id);
  await processNextSubmission(deps(), saved.id);
  release({ content: "Late text must not overwrite successful retry" });
  await new Promise((resolve) => setImmediate(resolve));
  const completed = await storage.getSubmission(saved.id);
  assert.equal(completed?.processingStatus, "complete");
  assert.equal(completed?.content, "A readable student answer");
  assert.equal(completed?.rawFileData, saved.rawFileData);
});

test("grading failure retries from checkpoint, with one result and one quota increment", async () => {
  const saved = await receipt();
  const before = (await storage.getCollege(collegeId))!.usedQuota;
  await processNextSubmission(deps({
    gradeAssignment: async () => { throw new Error("Temporary grading outage"); },
  }), saved.id);
  const retry = await storage.getSubmission(saved.id);
  assert.equal(retry?.needsVisionProcessing, false);
  assert.equal(retry?.processingStatus, "retry");
  assert.equal((await storage.getCollege(collegeId))!.usedQuota, before);
  await readyAgain(saved.id);
  await processNextSubmission(deps({
    processUploadedFile: async () => { assert.fail("Must use checkpoint, not extract twice"); },
  }), saved.id);
  assert.equal((await storage.getCollege(collegeId))!.usedQuota, before + 1);
  assert.equal(await processNextSubmission(deps(), saved.id), false);
  const results = await db.select().from(gradingResults).where(eq(gradingResults.submissionId, saved.id));
  assert.equal(results.length, 1);
});

test("empty extraction never grades placeholders and bounded failures retain originals", async () => {
  const saved = await receipt();
  const empty = deps({
    processUploadedFile: async () => ({ ...(await deps().processUploadedFile(original, "answer.png", "image/png")), content: "--- Page 1 ---" }),
    gradeAssignment: async () => { assert.fail("No grading without extracted text"); },
  });
  for (let i = 0; i < queue.MAX_PROCESSING_ATTEMPTS; i++) {
    await readyAgain(saved.id);
    await processNextSubmission(empty, saved.id);
  }
  const failed = await storage.getSubmission(saved.id);
  assert.equal(failed?.processingStatus, "failed");
  assert.ok(failed?.processingError);
  assert.equal(failed?.rawFileData, saved.rawFileData);
  assert.equal(failed?.isGraded, false);
  assert.equal(await queue.claimSubmission(saved.id), undefined);
});

test("quota exhaustion defers grading without losing extracted content or exhausting retries", async () => {
  const saved = await receipt();
  const usedQuota = (await storage.getCollege(collegeId))!.usedQuota;
  await storage.updateCollege(collegeId, { quota: usedQuota });
  try {
    await processNextSubmission(deps({
      gradeAssignment: async () => { assert.fail("No AI call when quota is exhausted"); },
    }), saved.id);
    const waiting = await storage.getSubmission(saved.id);
    assert.equal(waiting?.processingStatus, "retry");
    assert.equal(waiting?.needsVisionProcessing, false);
    assert.equal(waiting?.processingAttempts, 0);
    assert.equal(waiting?.rawFileData, saved.rawFileData);
  } finally {
    await storage.updateCollege(collegeId, { quota: null });
  }
  await readyAgain(saved.id);
  await processNextSubmission(deps(), saved.id);
  assert.equal((await storage.getSubmission(saved.id))?.processingStatus, "complete");
});

test("competing job completions cannot exceed the last available quota slot", async () => {
  const a = await receipt(), b = await receipt();
  const claimA = (await queue.claimSubmission(a.id))!;
  const claimB = (await queue.claimSubmission(b.id))!;
  const usedQuota = (await storage.getCollege(collegeId))!.usedQuota;
  await storage.updateCollege(collegeId, { quota: usedQuota + 1 });
  try {
    const outcomes = await Promise.all([claimA, claimB].map((claim) =>
      queue.finishSubmission(claim.id, claim.processingToken!, collegeId, {
        submissionId: claim.id, aiAnalysis: graded, finalScore: 90, maxScore: 100, percentage: 90, feedback: "Fixture",
      })));
    assert.deepEqual(outcomes.sort(), ["complete", "quota"]);
    assert.equal((await storage.getCollege(collegeId))!.usedQuota, usedQuota + 1);
  } finally {
    await storage.updateCollege(collegeId, { quota: null });
  }
});

test("public text submissions also enter the durable queue without file extraction", async () => {
  const textEmail = "text@example.invalid";
  await storage.updateAssignment(assignmentId, { allowedEmails: [email, textEmail] });
  const response = await fetch(uploadUrl(), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      studentName: "Text fixture", studentId: "fixture", studentEmail: textEmail,
      content: "An answer submitted as text",
    }),
  });
  assert.equal(response.status, 201);
  const { submissionId } = await response.json();
  const saved = await storage.getSubmission(submissionId);
  assert.equal(saved?.processingStatus, "pending");
  assert.equal(saved?.needsVisionProcessing, false);
  await processNextSubmission(deps({
    processUploadedFile: async () => { assert.fail("Text receipt must not extract a nonexistent file"); },
  }), submissionId);
  assert.equal((await storage.getSubmission(submissionId))?.processingStatus, "complete");
});

test("legacy error placeholders with originals are extracted instead of remaining pending", async () => {
  const saved = await receipt();
  await storage.updateSubmission(saved.id, {
    processingStatus: null, needsVisionProcessing: false,
    content: "[Error: Original file data not available for processing. Please resubmit your assignment.]",
  });
  let extracted = 0;
  await processNextSubmission(deps({
    processUploadedFile: async () => {
      extracted++;
      return { id: "fixture", originalName: "answer.png", content: "Recovered readable answer", size: original.length, type: "image/png" };
    },
  }), saved.id);
  assert.equal(extracted, 1);
  const recovered = await storage.getSubmission(saved.id);
  assert.equal(recovered?.isGraded, true);
  assert.equal(recovered?.processingStatus, "complete");
  assert.equal(recovered?.rawFileData, original.toString("base64"));
});

test("null characters from document extraction cannot block the database checkpoint", async () => {
  const source = Buffer.from("Readable\u0000student\u0000answer");
  const extracted = await processUploadedFile(source, "answer.txt", "text/plain", false);
  assert.equal(extracted.content, "Readable student answer");
  const saved = await receipt();
  await processNextSubmission(deps({
    processUploadedFile: async () => ({ ...extracted, content: "Readable\u0000student\u0000answer" }),
    gradeAssignment: async request => {
      assert.equal(request.studentResponse, "Readable student answer");
      return graded;
    },
  }), saved.id);
  const result = await storage.getSubmission(saved.id);
  assert.equal(result?.processingStatus, "complete");
  assert.equal(result?.content, "Readable student answer");
  assert.equal(result?.rawFileData, original.toString("base64"));
});

test("legacy failures with lost originals become actionable, not endlessly pending", async () => {
  const saved = await receipt();
  await storage.updateSubmission(saved.id, {
    processingStatus: null, needsVisionProcessing: false, rawFileData: null,
    content: "[Vision processing failed: Grading timeout after 60 seconds. Please resubmit your assignment.]",
  });
  await processNextSubmission(deps({
    gradeAssignment: async () => { assert.fail("Never grade an error placeholder"); },
  }), saved.id);
  const failed = await storage.getSubmission(saved.id);
  assert.equal(failed?.processingStatus, "failed");
  assert.match(failed?.processingError || "", /upload it again/);
  assert.equal(await queue.claimSubmission(saved.id), undefined);
  const response = await fetch(`${base}/api/submissions/${saved.id}/retry-processing`, {
    method: "POST", headers: { Cookie: authCookie },
  });
  assert.equal(response.status, 409);
});

test("instructor retry requeues failures, protects live leases and completed grades", async () => {
  const saved = await receipt();
  await storage.updateSubmission(saved.id, { processingStatus: "failed", processingAttempts: 5 });
  const retry = () => fetch(`${base}/api/submissions/${saved.id}/retry-processing`, {
    method: "POST", headers: { Cookie: authCookie },
  });
  assert.equal((await fetch(`${base}/api/submissions/${saved.id}/retry-processing`, { method: "POST" })).status, 401);
  assert.equal((await retry()).status, 202);
  assert.equal((await storage.getSubmission(saved.id))?.processingAttempts, 0);
  assert.ok(await queue.claimSubmission(saved.id));
  assert.equal((await retry()).status, 409);
  await storage.updateSubmission(saved.id, { processingStatus: "complete", isGraded: true });
  assert.equal((await retry()).status, 409);
});
