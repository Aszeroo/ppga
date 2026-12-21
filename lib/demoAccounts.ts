/**
 * D5: the seeded demo accounts (`64110001` and `64110002`) appear in class
 * rosters. Teacher-facing views label them as test accounts so staff do not
 * confuse them with real learners. No personal data is added.
 */
export const DEMO_STUDENT_IDS = ['64110001', '64110002'] as const

export function isDemoStudentId(studentId: string): boolean {
  return (DEMO_STUDENT_IDS as readonly string[]).includes(studentId.trim())
}
