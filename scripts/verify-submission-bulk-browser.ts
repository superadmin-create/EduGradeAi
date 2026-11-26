import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import { eq } from "drizzle-orm";
import { db } from "../server/db";
import { storage } from "../server/storage";
import { colleges, users, assignments, submissions, gradingResults, plagiarismResults, crossAssignmentFlags } from "../shared/schema";

// End-to-end verification uses only disposable development fixtures. Paid AI
// endpoints are intercepted in the browser; auth, browsing, files and deletion
// use the real server. No auth bypass is added to the application.
const base = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor<T>(fn: () => Promise<T>, message: string): Promise<T> {
  for (let attempt = 0; attempt < 120; attempt++) {
    const result = await fn().catch(() => null);
    if (result) return result;
    await delay(250);
  }
  throw new Error(message);
}
async function main() {
  const fixtureColleges: string[] = [], fixtureUsers: string[] = [], fixtureAssignments: string[] = [];
  const profile = await mkdtemp(join(tmpdir(), "submission-browser-"));
  let browser: ReturnType<typeof spawn> | undefined;
  let ws: WebSocket | undefined;
  try {
    const sessions: string[] = [];
    const password = randomUUID();
    for (let i = 0; i < 2; i++) {
      const [college] = await db.insert(colleges).values({ name: "Browser Verification", code: `T${randomUUID().slice(0, 7)}`.toUpperCase(), quota: null }).returning();
      fixtureColleges.push(college.id);
      const [user] = await db.insert(users).values({ name: "Test Instructor", username: `test-${randomUUID()}`, password, collegeId: college.id }).returning();
      fixtureUsers.push(user.id);
      const login = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ collegeCode: college.code, username: user.username, password }) });
      assert.equal(login.status, 200);
      sessions.push(login.headers.get("set-cookie")!.split(";")[0]);
    }
    const [oldAssignment] = await db.insert(assignments).values({ title: "Old assignment fixture", userId: fixtureUsers[0], caseStudyContent: "Test", createdAt: new Date("2025-01-01") }).returning();
    const [newAssignment] = await db.insert(assignments).values({ title: "New assignment fixture", userId: fixtureUsers[0], caseStudyContent: "Test", createdAt: new Date("2026-11-24") }).returning();
    fixtureAssignments.push(oldAssignment.id, newAssignment.id);
    const records = await db.insert(submissions).values([
      { assignmentId: oldAssignment.id, studentName: "Old Student", studentId: "old", content: "Test", submittedAt: new Date("2025-01-01"), isGraded: true, fileName: "work.txt", rawFileData: Buffer.from("old original").toString("base64"), fileMimeType: "text/plain" },
      { assignmentId: newAssignment.id, studentName: "New Student", studentId: "new", content: "Test", submittedAt: new Date("2026-11-24"), isGraded: true, fileName: "work.txt", rawFileData: Buffer.from("new original").toString("base64"), fileMimeType: "text/plain" },
      { assignmentId: newAssignment.id, studentName: "Middle Student", studentId: "middle", content: "Test", submittedAt: new Date("2026-01-01"), isGraded: true },
    ]).returning();
    const newest = records.find(row => row.studentId === "new")!;
    await db.insert(gradingResults).values({ submissionId: newest.id, aiAnalysis: { grade: "A", score: 10, maxScore: 10, percentage: 100, feedback: "Test", improvements: [], reasoning: "Test" }, finalScore: 10, maxScore: 10, percentage: 100, feedback: "Test" });
    await db.insert(plagiarismResults).values({ submissionId: newest.id, isAiGenerated: false, aiConfidence: 0 });
    await db.insert(crossAssignmentFlags).values({ submissionId: newest.id, collegeId: fixtureColleges[0], similarSubmissions: [] });
    assert.equal((await fetch(`${base}/api/submissions/${newest.id}`, { method: "DELETE" })).status, 401);
    assert.equal((await fetch(`${base}/api/submissions/${newest.id}`, { method: "DELETE", headers: { Cookie: sessions[1] } })).status, 403);
    assert.ok(await storage.getSubmission(newest.id));
    console.log("PASS unauthenticated and cross-college deletion denied");

    browser = spawn("chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=9223", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
    const targets = await waitFor(async () => {
      const response = await fetch("http://127.0.0.1:9223/json/list");
      return await response.json() as { type: string; webSocketDebuggerUrl: string }[];
    }, "Browser did not start");
    ws = new WebSocket(targets.find(target => target.type === "page")!.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => { ws!.once("open", resolve); ws!.once("error", reject); });
    let sequence = 0;
    const pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
    const call = (method: string, params: object = {}) => new Promise<any>((resolve, reject) => {
      const id = ++sequence; pending.set(id, { resolve, reject }); ws!.send(JSON.stringify({ id, method, params }));
    });
    const aiRequests: string[] = [];
    ws.on("message", async raw => {
      const message = JSON.parse(raw.toString());
      if (message.id) {
        const request = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) request?.reject(new Error(message.error.message));
        else request?.resolve(message.result);
      }
      if (message.method === "Fetch.requestPaused") {
        const { requestId, request } = message.params;
        aiRequests.push(request.url);
        const regrade = request.url.endsWith("/regrade");
        const fail = regrade && request.url.includes(records[0].id);
        const payload = fail ? { message: "Verification quota error" } : regrade
          ? { result: { grade: "A", score: 10, maxScore: 10 } }
          : { isAiGenerated: false, aiConfidence: 0, overallSimilarityScore: 0, similarSubmissions: [] };
        await call("Fetch.fulfillRequest", { requestId, responseCode: fail ? 403 : 200, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: Buffer.from(JSON.stringify(payload)).toString("base64") });
      }
    });
    await call("Network.enable");
    const cookieSplit = sessions[0].indexOf("=");
    await call("Network.setCookie", { name: sessions[0].slice(0, cookieSplit), value: sessions[0].slice(cookieSplit + 1), url: base });
    await call("Fetch.enable", { patterns: [{ urlPattern: "*/api/submissions/*/regrade" }, { urlPattern: "*/api/submissions/*/plagiarism-check" }] });
    await call("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    const evaluate = async (expression: string) => {
      const result = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
      return result.result.value;
    };
    const clickText = async (text: string) => {
      const clicked = await evaluate(`(() => { const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)}); if (!button || button.disabled) return false; button.click(); return true; })()`);
      assert.ok(clicked, `Could not click ${text}`);
    };
    const body = () => evaluate("document.body.innerText") as Promise<string>;
    await call("Page.navigate", { url: `${base}/submissions` });
    await waitFor(async () => (await body()).includes("New Student"), "Submissions did not load");
    const order = await evaluate("[...document.querySelectorAll('[data-testid^=\"card-submission-\"]')].map(e => e.getAttribute('data-testid'))");
    assert.deepEqual(order, [newest.id, records[2].id, records[0].id].map(id => `card-submission-${id}`));
    console.log("PASS real browser defaults to newest submissions first");
    await clickText("Select all 3 matching");
    assert.ok((await body()).includes("3 selected"));
    await clickText("Grade / retry");
    await waitFor(async () => (await body()).includes("Pending work will be queued"), "Regrade confirmation missing");
    await clickText("Start checks");
    await waitFor(async () => (await body()).includes("2 completed, 1 failed"), "Partial failure not reported");
    assert.ok((await body()).includes("1 selected"));
    console.log("PASS bulk regrade confirmation, progress, partial failure, and failed-row selection (AI intercepted)");
    await clickText("Select all 3 matching");
    await clickText("Recheck plagiarism");
    await clickText("Start checks");
    await waitFor(async () => (await body()).includes("3 completed, 0 failed"), "Plagiarism batch did not finish");
    assert.equal(aiRequests.filter(url => url.endsWith("/plagiarism-check")).length, 3);
    console.log("PASS bulk plagiarism recheck updates all selected rows (AI intercepted)");
    await clickText("Select all 3 matching");
    await clickText("Download ZIP (2)");
    await waitFor(async () => (await body()).includes("2 files included in ZIP"), "ZIP did not finish");
    console.log("PASS selected original files downloaded as ZIP, text-only work excluded");
    await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    assert.ok(await evaluate("document.documentElement.scrollWidth <= 390"), "Mobile layout overflows horizontally");
    await clickText("Delete");
    await waitFor(async () => (await body()).includes("This cannot be undone"), "Delete confirmation missing");
    await clickText("Cancel");
    assert.equal((await storage.getSubmissions(newAssignment.id)).length, 2);
    await clickText("Delete");
    await clickText("Permanently delete");
    await waitFor(async () => (await body()).includes("3 completed, 0 failed") && (await body()).includes("No submissions found"), "Bulk delete did not finish");
    for (const row of records) assert.equal(await storage.getSubmission(row.id), undefined);
    for (const table of [gradingResults, plagiarismResults, crossAssignmentFlags]) {
      assert.equal((await db.select().from(table).where(eq(table.submissionId, newest.id))).length, 0);
    }
    assert.equal(await storage.deleteSubmission(newest.id), false);
    console.log("PASS mobile layout, delete cancellation, confirmed bulk deletion and dependent-record cleanup");

    const input = async (selector: string, value: string) => {
      assert.ok(await evaluate(`(() => {
        const element = document.querySelector(${JSON.stringify(selector)});
        if (!element) return false;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, ${JSON.stringify(value)});
        element.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`), `Missing input ${selector}`);
    };
    await call("Page.navigate", { url: `${base}/assignments` });
    await waitFor(async () => (await body()).includes("Old assignment fixture"), "Assignments missing");
    await input('[data-testid="input-search-assignments"]', "New assignment");
    await waitFor(async () => !(await body()).includes("Old assignment fixture") && (await body()).includes("New assignment fixture"), "Assignment search did not filter");
    assert.ok(await evaluate("document.documentElement.scrollWidth <= 390"), "Assignment search overflows mobile");
    console.log("PASS assignment search filters cards on mobile");

    await call("Page.navigate", { url: `${base}/settings` });
    await waitFor(async () => (await body()).includes("Old assignment fixture"), "Settings links missing");
    await input('[data-testid="input-search-assignment-links"]', "new-assignment-fixture");
    await waitFor(async () => !(await body()).includes("Old assignment fixture") && (await body()).includes("New assignment fixture"), "Link search did not match URL");
    await input('[data-testid="input-search-assignment-links"]', "no-such-assignment");
    await waitFor(async () => (await body()).includes("No assignment links match"), "Search empty state missing");
    console.log("PASS settings searches assignment URLs and shows no-match feedback");

    await db.insert(submissions).values([
      { assignmentId: newAssignment.id, studentName: "Needs Original", studentId: "missing", content: "[Vision processing failed]", isGraded: false, processingStatus: "failed", processingError: "Ask the student for the original and upload it again." },
      { assignmentId: newAssignment.id, studentName: "Retry Original", studentId: "retry", content: "[Processing file]", isGraded: false, processingStatus: "failed", processingError: "Temporary processing failure", fileName: "answer.txt", fileMimeType: "text/plain", rawFileData: Buffer.from("test original").toString("base64") },
      { assignmentId: newAssignment.id, studentName: "Already Graded", studentId: "graded", content: "Answer", isGraded: true, processingStatus: "complete" },
    ]);
    await call("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await call("Page.navigate", { url: `${base}/` });
    await waitFor(async () => await evaluate("!!document.querySelector('[data-testid=\"stat-card-pending-grading\"]')"), "Overview missing");
    await evaluate("document.querySelector('[data-testid=\"stat-card-pending-grading\"]').click()");
    await waitFor(async () => (await body()).includes("Needs Original"), "Pending card did not open pending submissions");
    assert.ok((await evaluate("window.location.search")).includes("status=pending"));
    assert.ok(!(await body()).includes("Already Graded"), "Graded work leaked into pending view");
    assert.equal(await evaluate("document.querySelectorAll('[data-testid^=\"card-submission-\"]').length"), 2);
    assert.ok((await body()).includes("Needs attention"));
    assert.ok((await body()).includes("upload it again"));
    console.log("PASS Overview opens only ungraded work and displays recovery guidance");

    // Only intercept this instructor-triggered retry, so no paid AI job is
    // launched. The real retry API and claims are covered by queue tests.
    await call("Fetch.enable", { patterns: [{ urlPattern: "*/api/submissions/*/retry-processing" }] });
    const pendingRows = await storage.getSubmissions(newAssignment.id);
    const retryRow = pendingRows.find(row => row.studentId === "retry")!;
    await evaluate(`document.querySelector('[data-testid="button-regrade-${retryRow.id}"]').click()`);
    await waitFor(async () => aiRequests.some(url => url.endsWith("/retry-processing")), "Retry processing button did not request recovery");
    console.log("PASS pending row retry uses the processing endpoint, not regrade (AI intercepted)");
  } finally {
    ws?.close();
    browser?.kill("SIGTERM");
    for (const id of fixtureAssignments) await storage.deleteAssignment(id);
    for (const id of fixtureUsers) await db.delete(users).where(eq(users.id, id));
    for (const id of fixtureColleges) await db.delete(colleges).where(eq(colleges.id, id));
    await delay(500);
    await rm(profile, { recursive: true, force: true });
  }
}
main().then(() => process.exit(0)).catch(error => { console.error(error.message); process.exit(1); });
