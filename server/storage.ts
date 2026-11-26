import { type User, type InsertUser, type Assignment, type InsertAssignment, type Submission, type InsertSubmission, type GradingResult, type InsertGradingResult, type College, type InsertCollege, type PlagiarismResult, type InsertPlagiarismResult, type OtpRequest, type InsertOtpRequest, type CrossAssignmentFlag, type InsertCrossAssignmentFlag, users, assignments, submissions, gradingResults, colleges, plagiarismResults, otpRequests, crossAssignmentFlags } from "@shared/schema";
import { db } from "./db";
import { eq, and, sql, or, like, lt, gt, inArray, getTableColumns, type SQL } from "drizzle-orm";

export interface IStorage {
  getCollege(id: string): Promise<College | undefined>;
  getCollegeByCode(code: string): Promise<College | undefined>;
  getColleges(): Promise<College[]>;
  createCollege(college: InsertCollege): Promise<College>;
  updateCollege(id: string, data: Partial<College>): Promise<College | undefined>;
  incrementCollegeUsedQuota(collegeId: string): Promise<College | undefined>;
  
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  getUserByUsernameAndCollege(username: string, collegeId: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;

  getAssignment(id: string): Promise<Assignment | undefined>;
  getAssignments(userId: string): Promise<Assignment[]>;
  getAssignmentsByCollege(collegeId: string): Promise<Assignment[]>;
  getAssignmentSummaries(userId: string): Promise<Record<string, { submissions: number; graded: number }>>;
  createAssignment(assignment: InsertAssignment): Promise<Assignment>;
  updateAssignment(id: string, assignment: Partial<Assignment>): Promise<Assignment | undefined>;
  deleteAssignment(id: string): Promise<boolean>;

  getSubmission(id: string): Promise<Submission | undefined>;
  getSubmissions(assignmentId: string): Promise<(Omit<Submission, 'rawFileData'> & { rawFileData?: null })[]>;
  getAllSubmissionsWithContentByCollege(collegeId: string): Promise<any[]>;
  getAllSubmissionsByCollege(collegeId: string): Promise<any[]>;
  getSubmissionsByStudent(studentId: string): Promise<Submission[]>;
  getSubmissionByAssignmentAndEmail(assignmentId: string, email: string): Promise<Submission | undefined>;
  createSubmission(submission: InsertSubmission): Promise<Submission>;
  createPublicSubmission(submission: InsertSubmission, needsVisionProcessing: boolean): Promise<{ submission: Submission; created: boolean }>;
  updateSubmission(id: string, submission: Partial<Submission>): Promise<Submission | undefined>;
  deleteSubmission(id: string): Promise<boolean>;

  getGradingResult(submissionId: string): Promise<GradingResult | undefined>;
  getGradingResults(assignmentId: string): Promise<GradingResult[]>;
  createGradingResult(result: InsertGradingResult): Promise<GradingResult>;
  deleteGradingResult(submissionId: string): Promise<boolean>;
  
  getPendingSubmissions(): Promise<Submission[]>;
  getSubmissionsNeedingVisionProcessing(): Promise<Submission[]>;

  getAssignmentStats(userId: string): Promise<{
    totalAssignments: number;
    pendingGrading: number;
    totalStudents: number;
    averageGrade: number;
  }>;
  
  getCollegeStats(collegeId: string): Promise<{
    totalAssignments: number;
    pendingGrading: number;
    totalStudents: number;
    averageGrade: number;
    quotaUsed: number;
    quotaTotal: number | null | undefined;
  }>;

  getPlagiarismResult(submissionId: string): Promise<PlagiarismResult | undefined>;
  createPlagiarismResult(result: InsertPlagiarismResult): Promise<PlagiarismResult>;
  deletePlagiarismResult(submissionId: string): Promise<boolean>;
  getSubmissionsForPlagiarismCheck(assignmentId: string, excludeSubmissionId: string): Promise<(Omit<Submission, 'rawFileData'> & { rawFileData?: null })[]>;

  createOtpRequest(request: InsertOtpRequest): Promise<OtpRequest>;
  getOtpRequest(id: string): Promise<OtpRequest | undefined>;
  updateOtpRequest(id: string, data: Partial<OtpRequest>): Promise<OtpRequest | undefined>;
  getRecentOtpRequestsByEmail(email: string, collegeId: string, minutesAgo: number): Promise<OtpRequest[]>;
  cleanupExpiredOtpRequests(): Promise<number>;

  saveCrossAssignmentFlag(flag: InsertCrossAssignmentFlag): Promise<CrossAssignmentFlag>;
  getCrossAssignmentFlag(submissionId: string): Promise<CrossAssignmentFlag | undefined>;
  getCrossAssignmentFlagsByCollege(collegeId: string): Promise<CrossAssignmentFlag[]>;
  replaceCrossAssignmentFlagsForCollege(collegeId: string, flags: InsertCrossAssignmentFlag[]): Promise<void>;
}

export class DatabaseStorage implements IStorage {
  async getCollege(id: string): Promise<College | undefined> {
    const [college] = await db.select().from(colleges).where(eq(colleges.id, id));
    return college;
  }

  async getCollegeByCode(code: string): Promise<College | undefined> {
    const [college] = await db.select().from(colleges).where(eq(colleges.code, code.toUpperCase()));
    return college;
  }

  async getColleges(): Promise<College[]> {
    return db.select().from(colleges);
  }

  async createCollege(insertCollege: InsertCollege): Promise<College> {
    const [college] = await db.insert(colleges).values({
      name: insertCollege.name,
      code: insertCollege.code.toUpperCase(),
      quota: insertCollege.quota,
      isActive: insertCollege.isActive ?? true,
    }).returning();
    return college;
  }

  async updateCollege(id: string, data: Partial<College>): Promise<College | undefined> {
    const [updated] = await db.update(colleges)
      .set(data)
      .where(eq(colleges.id, id))
      .returning();
    return updated;
  }

  async incrementCollegeUsedQuota(collegeId: string): Promise<College | undefined> {
    const [updated] = await db.update(colleges)
      .set({ usedQuota: sql`${colleges.usedQuota} + 1` })
      .where(eq(colleges.id, collegeId))
      .returning();
    return updated;
  }

  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user;
  }

  async getUserByUsernameAndCollege(username: string, collegeId: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(
      and(eq(users.username, username), eq(users.collegeId, collegeId))
    );
    return user;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values({
      ...insertUser,
      role: insertUser.role || "professor"
    }).returning();
    return user;
  }

  async getAssignment(id: string): Promise<Assignment | undefined> {
    const [assignment] = await db.select().from(assignments).where(eq(assignments.id, id));
    return assignment;
  }

  async getAssignments(userId: string): Promise<Assignment[]> {
    return db.select().from(assignments).where(eq(assignments.userId, userId));
  }

  async getAssignmentsByCollege(collegeId: string): Promise<Assignment[]> {
    return db.select(getTableColumns(assignments)).from(assignments)
      .innerJoin(users, eq(assignments.userId, users.id))
      .where(eq(users.collegeId, collegeId));
  }

  async getAssignmentSummaries(userId: string): Promise<Record<string, { submissions: number; graded: number }>> {
    const rows = await db.select({
      id: assignments.id,
      submissions: sql<number>`count(${submissions.id})::int`,
      graded: sql<number>`(count(${submissions.id}) filter (where ${submissions.isGraded} = true))::int`,
    }).from(assignments)
      .leftJoin(submissions, eq(submissions.assignmentId, assignments.id))
      .where(eq(assignments.userId, userId))
      .groupBy(assignments.id);
    return Object.fromEntries(rows.map(({ id, submissions, graded }) => [id, { submissions, graded }]));
  }

  async createAssignment(insertAssignment: InsertAssignment): Promise<Assignment> {
    const [assignment] = await db.insert(assignments).values({
      title: insertAssignment.title,
      description: insertAssignment.description || null,
      caseStudyContent: insertAssignment.caseStudyContent,
      maxPoints: insertAssignment.maxPoints,
      dueDate: null,
      userId: insertAssignment.userId,
      allowedEmails: insertAssignment.allowedEmails || null,
    }).returning();
    return assignment;
  }

  async updateAssignment(id: string, updateData: Partial<Assignment>): Promise<Assignment | undefined> {
    const [updated] = await db.update(assignments)
      .set(updateData)
      .where(eq(assignments.id, id))
      .returning();
    return updated;
  }

  async deleteAssignment(id: string): Promise<boolean> {
    return db.transaction(async (tx) => {
      // Lock the parent so new submissions cannot be added during cleanup.
      const [assignment] = await tx.select({ id: assignments.id }).from(assignments)
        .where(eq(assignments.id, id)).for("update");
      if (!assignment) return false;

      const submissionIds = tx.select({ id: submissions.id }).from(submissions)
        .where(eq(submissions.assignmentId, id));
      await tx.delete(gradingResults).where(inArray(gradingResults.submissionId, submissionIds));
      await tx.delete(plagiarismResults).where(inArray(plagiarismResults.submissionId, submissionIds));
      await tx.delete(crossAssignmentFlags).where(inArray(crossAssignmentFlags.submissionId, submissionIds));
      await tx.delete(otpRequests).where(eq(otpRequests.assignmentId, id));
      await tx.delete(submissions).where(eq(submissions.assignmentId, id));
      const deleted = await tx.delete(assignments).where(eq(assignments.id, id))
        .returning({ id: assignments.id });
      return deleted.length > 0;
    });
  }

  async getSubmission(id: string): Promise<Submission | undefined> {
    const [submission] = await db.select().from(submissions).where(eq(submissions.id, id));
    return submission;
  }

  async getSubmissions(assignmentId: string): Promise<(Omit<Submission, 'rawFileData'> & { rawFileData?: null })[]> {
    return db.select({
      id: submissions.id,
      assignmentId: submissions.assignmentId,
      studentName: submissions.studentName,
      studentId: submissions.studentId,
      studentEmail: submissions.studentEmail,
      content: submissions.content,
      fileName: submissions.fileName,
      fileMimeType: submissions.fileMimeType,
      needsVisionProcessing: submissions.needsVisionProcessing,
      processingStatus: submissions.processingStatus,
      processingToken: submissions.processingToken,
      processingLeaseUntil: submissions.processingLeaseUntil,
      processingAttempts: submissions.processingAttempts,
      processingNextAttemptAt: submissions.processingNextAttemptAt,
      processingError: submissions.processingError,
      submittedAt: submissions.submittedAt,
      isGraded: submissions.isGraded,
    }).from(submissions).where(eq(submissions.assignmentId, assignmentId));
  }

  async getAllSubmissionsByCollege(collegeId: string): Promise<any[]> {
    const allSubs = await db.select({
      id: submissions.id,
      assignmentId: submissions.assignmentId,
      studentName: submissions.studentName,
      studentId: submissions.studentId,
      studentEmail: submissions.studentEmail,
      fileName: submissions.fileName,
      submittedAt: submissions.submittedAt,
      isGraded: submissions.isGraded,
      assignmentTitle: assignments.title,
      processingStatus: submissions.processingStatus,
      processingError: submissions.processingError,
      needsVisionProcessing: submissions.needsVisionProcessing,
      hasOriginalFile: sql<boolean>`${submissions.rawFileData} IS NOT NULL AND ${submissions.rawFileData} <> ''`,
    }).from(submissions)
      .innerJoin(assignments, eq(submissions.assignmentId, assignments.id))
      .innerJoin(users, eq(assignments.userId, users.id))
      .where(eq(users.collegeId, collegeId));
    return allSubs;
  }

  // Loads every submission for a college WITH content in a single query.
  // Excludes rawFileData (huge base64 blobs) to stay memory-safe.
  async getAllSubmissionsWithContentByCollege(collegeId: string): Promise<any[]> {
    const collegeAssignments = await this.getAssignmentsByCollege(collegeId);
    if (collegeAssignments.length === 0) return [];
    const assignmentIds = collegeAssignments.map(a => a.id);
    return db.select({
      id: submissions.id,
      assignmentId: submissions.assignmentId,
      studentName: submissions.studentName,
      studentId: submissions.studentId,
      studentEmail: submissions.studentEmail,
      content: submissions.content,
      isGraded: submissions.isGraded,
    }).from(submissions).where(
      inArray(submissions.assignmentId, assignmentIds)
    );
  }

  async getSubmissionsByStudent(studentId: string): Promise<Submission[]> {
    return db.select().from(submissions).where(eq(submissions.studentId, studentId));
  }

  async getSubmissionByAssignmentAndEmail(assignmentId: string, email: string): Promise<Submission | undefined> {
    const [submission] = await db.select().from(submissions).where(
      and(
        eq(submissions.assignmentId, assignmentId),
        eq(submissions.studentEmail, email.toLowerCase().trim())
      )
    );
    return submission;
  }

  async createSubmission(insertSubmission: InsertSubmission): Promise<Submission> {
    const [submission] = await db.insert(submissions).values({
      ...insertSubmission,
      fileName: insertSubmission.fileName || null,
    }).returning();
    return submission;
  }

  async createPublicSubmission(insertSubmission: InsertSubmission, needsVisionProcessing: boolean): Promise<{ submission: Submission; created: boolean }> {
    const email = insertSubmission.studentEmail?.toLowerCase().trim();
    if (!email) throw new Error("Email address is required");
    return db.transaction(async (tx) => {
      // Historical duplicates prevent a unique index. Serialize public uploads
      // across server instances so a retry cannot create a second submission.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${insertSubmission.assignmentId}), hashtext(${email}))`);
      const [existing] = await tx.select().from(submissions).where(and(
        eq(submissions.assignmentId, insertSubmission.assignmentId),
        eq(submissions.studentEmail, email)
      )).limit(1);
      if (existing) return { submission: existing, created: false };
      const [submission] = await tx.insert(submissions).values({
        ...insertSubmission,
        studentEmail: email,
        needsVisionProcessing,
        processingStatus: "pending",
      }).returning();
      return { submission, created: true };
    });
  }

  async updateSubmission(id: string, updateData: Partial<Submission>): Promise<Submission | undefined> {
    const [updated] = await db.update(submissions)
      .set(updateData)
      .where(eq(submissions.id, id))
      .returning();
    return updated;
  }

  async deleteSubmission(id: string): Promise<boolean> {
    return db.transaction(async tx => {
      // Keep each item atomic. A batch reports success/failure per submission.
      const [existing] = await tx.select({ id: submissions.id }).from(submissions)
        .where(eq(submissions.id, id)).for("update");
      if (!existing) return false;
      await tx.delete(gradingResults).where(eq(gradingResults.submissionId, id));
      await tx.delete(plagiarismResults).where(eq(plagiarismResults.submissionId, id));
      await tx.delete(crossAssignmentFlags).where(eq(crossAssignmentFlags.submissionId, id));
      await tx.delete(submissions).where(eq(submissions.id, id));
      return true;
    });
  }

  async getGradingResult(submissionId: string): Promise<GradingResult | undefined> {
    const [result] = await db.select().from(gradingResults).where(eq(gradingResults.submissionId, submissionId));
    return result;
  }

  async getGradingResults(assignmentId: string): Promise<GradingResult[]> {
    // Keep the existing one-result-per-submission behavior without loading
    // document contents or making a separate query for every student.
    return db.selectDistinctOn([gradingResults.submissionId], getTableColumns(gradingResults))
      .from(gradingResults)
      .innerJoin(submissions, eq(gradingResults.submissionId, submissions.id))
      .where(eq(submissions.assignmentId, assignmentId));
  }

  async createGradingResult(insertResult: InsertGradingResult): Promise<GradingResult> {
    const [result] = await db.insert(gradingResults).values({
      submissionId: insertResult.submissionId,
      aiAnalysis: insertResult.aiAnalysis,
      finalScore: insertResult.finalScore,
      maxScore: insertResult.maxScore,
      percentage: insertResult.percentage,
      feedback: insertResult.feedback,
    }).returning();
    
    await this.updateSubmission(result.submissionId, { isGraded: true });
    
    return result;
  }

  async deleteGradingResult(submissionId: string): Promise<boolean> {
    await db.delete(gradingResults).where(eq(gradingResults.submissionId, submissionId));
    return true;
  }

  async getPendingSubmissions(): Promise<Submission[]> {
    return db.select().from(submissions).where(
      or(
        eq(submissions.isGraded, false),
        like(submissions.content, '[Processing file...]%')
      )
    );
  }

  async getSubmissionsNeedingVisionProcessing(): Promise<Submission[]> {
    return db.select().from(submissions).where(
      eq(submissions.needsVisionProcessing, true)
    );
  }

  async getAssignmentStats(userId: string): Promise<{
    totalAssignments: number;
    pendingGrading: number;
    totalStudents: number;
    averageGrade: number;
  }> {
    return this.summarizeAssignments(eq(assignments.userId, userId));
  }

  private async summarizeAssignments(scope: SQL) {
    // Aggregate in PostgreSQL: no file data, feedback, or per-student queries.
    const result = await db.execute(sql`
      WITH scoped_assignments AS (
        SELECT ${assignments.id} AS id FROM ${assignments} WHERE ${scope}
      ), scoped_submissions AS (
        SELECT s.id, s.student_id, s.is_graded
        FROM submissions s JOIN scoped_assignments a ON a.id = s.assignment_id
      ), scoped_grades AS (
        SELECT DISTINCT ON (g.submission_id) g.submission_id, g.percentage
        FROM grading_results g JOIN scoped_submissions s ON s.id = g.submission_id
      )
      SELECT
        (SELECT count(*)::int FROM scoped_assignments) AS total_assignments,
        (SELECT count(*)::int FROM scoped_submissions WHERE is_graded = false) AS pending_grading,
        (SELECT count(DISTINCT student_id)::int FROM scoped_submissions) AS total_students,
        (SELECT coalesce(avg(percentage), 0)::float8 FROM scoped_grades) AS average_grade
    `);
    const row = result.rows[0];
    return {
      totalAssignments: Number(row.total_assignments),
      pendingGrading: Number(row.pending_grading),
      totalStudents: Number(row.total_students),
      averageGrade: Math.round(Number(row.average_grade)),
    };
  }

  async getCollegeStats(collegeId: string): Promise<{
    totalAssignments: number;
    pendingGrading: number;
    totalStudents: number;
    averageGrade: number;
    quotaUsed: number;
    quotaTotal: number | null | undefined;
  }> {
    const college = await this.getCollege(collegeId);
    if (!college) {
      return {
        totalAssignments: 0,
        pendingGrading: 0,
        totalStudents: 0,
        averageGrade: 0,
        quotaUsed: 0,
        quotaTotal: 0,
      };
    }

    const stats = await this.summarizeAssignments(inArray(
      assignments.userId,
      db.select({ id: users.id }).from(users).where(eq(users.collegeId, collegeId))
    ));

    return {
      ...stats,
      quotaUsed: college.usedQuota,
      quotaTotal: college.quota ?? null,
    };
  }

  async getPlagiarismResult(submissionId: string): Promise<PlagiarismResult | undefined> {
    const [result] = await db.select().from(plagiarismResults).where(eq(plagiarismResults.submissionId, submissionId));
    return result;
  }

  async createPlagiarismResult(insertResult: InsertPlagiarismResult): Promise<PlagiarismResult> {
    // Delete existing result if any
    await db.delete(plagiarismResults).where(eq(plagiarismResults.submissionId, insertResult.submissionId));
    
    const [result] = await db.insert(plagiarismResults).values({
      submissionId: insertResult.submissionId,
      isAiGenerated: insertResult.isAiGenerated,
      aiConfidence: insertResult.aiConfidence,
      aiExplanation: insertResult.aiExplanation,
      similarSubmissions: insertResult.similarSubmissions,
      overallSimilarityScore: insertResult.overallSimilarityScore ?? 0,
    }).returning();
    return result;
  }

  async deletePlagiarismResult(submissionId: string): Promise<boolean> {
    await db.delete(plagiarismResults).where(eq(plagiarismResults.submissionId, submissionId));
    return true;
  }

  async getSubmissionsForPlagiarismCheck(assignmentId: string, excludeSubmissionId: string): Promise<(Omit<Submission, 'rawFileData'> & { rawFileData?: null })[]> {
    const allSubmissions = await this.getSubmissions(assignmentId);
    return allSubmissions.filter(s => s.id !== excludeSubmissionId && s.content && s.content.trim().length > 0);
  }

  async createOtpRequest(request: InsertOtpRequest): Promise<OtpRequest> {
    const [otpRequest] = await db.insert(otpRequests).values({
      email: request.email,
      collegeId: request.collegeId,
      assignmentId: request.assignmentId || null,
      otpHash: request.otpHash,
      expiresAt: request.expiresAt,
    }).returning();
    return otpRequest;
  }

  async getOtpRequest(id: string): Promise<OtpRequest | undefined> {
    const [request] = await db.select().from(otpRequests).where(eq(otpRequests.id, id));
    return request;
  }

  async updateOtpRequest(id: string, data: Partial<OtpRequest>): Promise<OtpRequest | undefined> {
    const [updated] = await db.update(otpRequests)
      .set(data)
      .where(eq(otpRequests.id, id))
      .returning();
    return updated;
  }

  async getRecentOtpRequestsByEmail(email: string, collegeId: string, minutesAgo: number): Promise<OtpRequest[]> {
    const cutoffTime = new Date(Date.now() - minutesAgo * 60 * 1000);
    return db.select().from(otpRequests).where(
      and(
        eq(otpRequests.email, email.toLowerCase()),
        eq(otpRequests.collegeId, collegeId),
        gt(otpRequests.createdAt, cutoffTime)
      )
    );
  }

  async cleanupExpiredOtpRequests(): Promise<number> {
    const result = await db.delete(otpRequests).where(
      lt(otpRequests.expiresAt, new Date())
    ).returning();
    return result.length;
  }

  async saveCrossAssignmentFlag(flag: InsertCrossAssignmentFlag): Promise<CrossAssignmentFlag> {
    // Replace existing flag for this submission
    await db.delete(crossAssignmentFlags).where(eq(crossAssignmentFlags.submissionId, flag.submissionId));
    const [result] = await db.insert(crossAssignmentFlags).values({
      submissionId: flag.submissionId,
      collegeId: flag.collegeId,
      similarSubmissions: flag.similarSubmissions,
      maxSimilarityScore: flag.maxSimilarityScore,
    }).returning();
    return result;
  }

  async getCrossAssignmentFlag(submissionId: string): Promise<CrossAssignmentFlag | undefined> {
    const [result] = await db.select().from(crossAssignmentFlags)
      .where(eq(crossAssignmentFlags.submissionId, submissionId));
    return result;
  }

  async getCrossAssignmentFlagsByCollege(collegeId: string): Promise<CrossAssignmentFlag[]> {
    return db.select().from(crossAssignmentFlags)
      .where(eq(crossAssignmentFlags.collegeId, collegeId));
  }

  // Bulk replace for the backfill: one delete plus batched inserts, instead of
  // a delete+insert round trip per submission.
  async replaceCrossAssignmentFlagsForCollege(
    collegeId: string,
    flags: InsertCrossAssignmentFlag[]
  ): Promise<void> {
    // Single transaction: a crash midway must not leave the college with its
    // old flags deleted and the new ones missing.
    await db.transaction(async (tx) => {
      await tx.delete(crossAssignmentFlags).where(eq(crossAssignmentFlags.collegeId, collegeId));
      const BATCH_SIZE = 200;
      for (let i = 0; i < flags.length; i += BATCH_SIZE) {
        const chunk = flags.slice(i, i + BATCH_SIZE);
        if (chunk.length === 0) continue;
        await tx.insert(crossAssignmentFlags).values(chunk as any);
      }
    });
  }
}

export const storage = new DatabaseStorage();
