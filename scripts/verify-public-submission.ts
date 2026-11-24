import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { storage } from "../server/storage";
import { db } from "../server/db";
import { assignments, users } from "../shared/schema";

async function main() {
  const [user] = await db.select({ id: users.id }).from(users).limit(1);
  assert.ok(user);
  const ids: string[] = [];
  try {
    for (let i = 0; i < 2; i++) {
      const [assignment] = await db.insert(assignments).values({
        title: `Upload verification ${randomUUID()}`, caseStudyContent: "Disposable fixture", userId: user.id,
      }).returning();
      ids.push(assignment.id);
    }
    const data = {
      assignmentId: ids[0], studentName: "Upload verification", studentId: "verification",
      studentEmail: "upload-verification@example.invalid", content: "[Verification placeholder]",
    };
    const results = await Promise.all(Array.from({ length: 5 }, () => storage.createPublicSubmission(data, true)));
    assert.equal(results.filter((result) => result.created).length, 1);
    assert.equal(new Set(results.map((result) => result.submission.id)).size, 1);
    assert.equal(results[0].submission.needsVisionProcessing, true);
    assert.equal((await storage.getSubmissions(ids[0])).length, 1);
    const differentAssignment = await storage.createPublicSubmission({ ...data, assignmentId: ids[1] }, false);
    assert.equal(differentAssignment.created, true);
    console.log("PASS: five concurrent uploads saved once, processing flag saved atomically, same email allowed on a different assignment");
  } finally {
    for (const id of ids) await storage.deleteAssignment(id);
  }
}
main().then(() => process.exit(0)).catch((error) => { console.error(error); process.exit(1); });
