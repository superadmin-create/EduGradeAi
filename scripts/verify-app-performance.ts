import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "../server/db";
import { storage } from "../server/storage";
import { assignments, colleges, users, submissions, gradingResults } from "../shared/schema";
import { eq, sql } from "drizzle-orm";

// Only reads the existing corpus. All writes below are isolated test fixtures.
async function verifyCorpus() {
  const dataset = await db.execute(sql`
    SELECT u.college_id, count(DISTINCT a.id)::int AS assignments, count(s.id)::int AS submissions
    FROM users u JOIN assignments a ON a.user_id = u.id
    LEFT JOIN submissions s ON s.assignment_id = a.id
    WHERE u.college_id IS NOT NULL GROUP BY u.college_id ORDER BY count(s.id) DESC LIMIT 1
  `);
  const largest = dataset.rows[0];
  assert.ok(largest, "The performance check requires an existing corpus");
  const collegeId = String(largest.college_id);

  // Independent, narrow reference read. No document contents or base64 files.
  const rows = await db.select({
    assignmentId: assignments.id, userId: users.id, submissionId: submissions.id,
    studentId: submissions.studentId, isGraded: submissions.isGraded,
    gradeId: gradingResults.id, percentage: gradingResults.percentage,
  }).from(assignments)
    .innerJoin(users, eq(assignments.userId, users.id))
    .leftJoin(submissions, eq(submissions.assignmentId, assignments.id))
    .leftJoin(gradingResults, eq(gradingResults.submissionId, submissions.id))
    .where(eq(users.collegeId, collegeId));

  const assignmentIds = new Set(rows.map((row) => row.assignmentId));
  const studentIds = new Set(rows.filter((row) => row.submissionId).map((row) => row.studentId));
  const uniqueSubmissions = new Map(rows.filter((row) => row.submissionId).map((row) => [row.submissionId!, row]));
  const grades = [...uniqueSubmissions.values()].filter((row) => row.gradeId).map((row) => row.percentage!);
  const expected = {
    totalAssignments: assignmentIds.size,
    pendingGrading: [...uniqueSubmissions.values()].filter((row) => !row.isGraded).length,
    totalStudents: studentIds.size,
    averageGrade: grades.length ? Math.round(grades.reduce((sum, value) => sum + value, 0) / grades.length) : 0,
  };
  const started = performance.now();
  const stats = await storage.getCollegeStats(collegeId);
  const elapsedMs = Math.round((performance.now() - started) * 10) / 10;
  const { quotaUsed, quotaTotal, ...actual } = stats;
  assert.deepEqual(actual, expected);
  console.log("PASS: dashboard totals match the independent reference", {
    assignments: largest.assignments, submissions: largest.submissions, elapsedMs,
  });

  const userId = rows[0].userId;
  const summaryStart = performance.now();
  const summary = await storage.getAssignmentSummaries(userId);
  for (const id of new Set(rows.filter((row) => row.userId === userId).map((row) => row.assignmentId))) {
    const expectedRows = [...uniqueSubmissions.values()].filter((row) => row.assignmentId === id);
    assert.deepEqual(summary[id], { submissions: expectedRows.length, graded: expectedRows.filter((row) => row.isGraded).length });
  }
  console.log("PASS: assignment counts and progress match every assignment", {
    elapsedMs: Math.round((performance.now() - summaryStart) * 10) / 10,
    responseBytes: Buffer.byteLength(JSON.stringify(summary)),
  });

  const listStart = performance.now();
  const list = await storage.getAllSubmissionsByCollege(collegeId);
  assert.equal(list.length, uniqueSubmissions.size);
  assert.ok(list.every((row) => row.assignmentTitle && !("rawFileData" in row) && !("content" in row)));
  console.log("PASS: submission list keeps assignment titles without document data", {
    elapsedMs: Math.round((performance.now() - listStart) * 10) / 10,
    responseBytes: Buffer.byteLength(JSON.stringify(list)),
    maxRenderedCards: Math.min(50, list.length),
  });
}

async function verifyEdgeCases() {
  const fixtureCollegeIds: string[] = [];
  const fixtureUserIds: string[] = [];
  const fixtureAssignmentIds: string[] = [];
  try {
    for (let i = 0; i < 2; i++) {
      const [college] = await db.insert(colleges).values({ name: "Performance verification", code: `VERIFY-${randomUUID()}`, quota: 20, usedQuota: 7 }).returning();
      fixtureCollegeIds.push(college.id);
      const [user] = await db.insert(users).values({
        username: `verification-${randomUUID()}`, password: randomUUID(), name: "Performance verification", collegeId: college.id,
      }).returning();
      fixtureUserIds.push(user.id);
      const [assignment] = await db.insert(assignments).values({
        title: "Performance verification", userId: user.id, caseStudyContent: "Disposable fixture",
      }).returning();
      fixtureAssignmentIds.push(assignment.id);
    }
    const [empty] = await db.insert(assignments).values({
      title: "Empty assignment verification", userId: fixtureUserIds[0], caseStudyContent: "Disposable fixture",
    }).returning();
    fixtureAssignmentIds.push(empty.id);

    for (let i = 0; i < 3; i++) {
      const [submission] = await db.insert(submissions).values({
        assignmentId: fixtureAssignmentIds[i === 2 ? 1 : 0],
        studentName: "Performance verification", studentId: "same-student",
        content: "Disposable fixture", isGraded: i !== 1,
      }).returning();
      if (i !== 1) await db.insert(gradingResults).values({
        submissionId: submission.id, finalScore: i === 2 ? 0 : 80, maxScore: 100,
        percentage: i === 2 ? 0 : 80, feedback: "Test",
        aiAnalysis: { grade: "Test", score: 80, maxScore: 100, percentage: 80, feedback: "Test", improvements: [], reasoning: "Test" },
      });
    }
    assert.deepEqual(await storage.getCollegeStats(fixtureCollegeIds[0]), {
      totalAssignments: 2, pendingGrading: 1, totalStudents: 1, averageGrade: 80, quotaUsed: 7, quotaTotal: 20,
    });
    assert.deepEqual(await storage.getAssignmentStats(fixtureUserIds[0]), {
      totalAssignments: 2, pendingGrading: 1, totalStudents: 1, averageGrade: 80,
    });
    const summary = await storage.getAssignmentSummaries(fixtureUserIds[0]);
    assert.deepEqual(summary, {
      [fixtureAssignmentIds[0]]: { submissions: 2, graded: 1 },
      [empty.id]: { submissions: 0, graded: 0 },
    });
    const grades = await storage.getGradingResults(fixtureAssignmentIds[0]);
    assert.equal(grades.length, 1);
    assert.equal(grades[0].percentage, 80);
    assert.equal((await storage.getAllSubmissionsByCollege(fixtureCollegeIds[0])).length, 2);
    assert.deepEqual(await storage.getAssignmentSummaries(randomUUID()), {});
    assert.deepEqual(await storage.getCollegeStats(randomUUID()), {
      totalAssignments: 0, pendingGrading: 0, totalStudents: 0, averageGrade: 0, quotaUsed: 0, quotaTotal: 0,
    });
    assert.deepEqual(await storage.getAssignmentStats(randomUUID()), {
      totalAssignments: 0, pendingGrading: 0, totalStudents: 0, averageGrade: 0,
    });
    console.log("PASS: college/user isolation, empty assignments, pending work, distinct students, grades, quotas, and empty-account totals");
  } finally {
    for (const id of fixtureAssignmentIds) await storage.deleteAssignment(id);
    for (const id of fixtureUserIds) await db.delete(users).where(eq(users.id, id));
    for (const id of fixtureCollegeIds) await db.delete(colleges).where(eq(colleges.id, id));
  }
}

verifyCorpus().then(verifyEdgeCases).then(() => process.exit(0)).catch((error) => { console.error(error); process.exit(1); });
