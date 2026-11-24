/** Deterministic, entirely fictional data. */
export const SEMESTER = '2026-2027-1';
export const STUDENT_COUNT = 250;

export interface Student {
  studentId: string;
  displayName: string;
}
export interface Course {
  courseId: string;
  title: string;
  credits: number;
}

export const STUDENTS: Student[] = Array.from({ length: STUDENT_COUNT }, (_, i) => {
  const number = String(i + 1).padStart(4, '0');
  return { studentId: `DEMO-STU-${number}`, displayName: `Sinh viên Demo ${number}` };
});

const COURSE_FIXTURES: [string, number][] = [
  ['Nhập môn tích hợp hệ thống', 3],
  ['Hệ thống phân tán', 4],
  ['Cơ sở dữ liệu', 3],
  ['Hệ điều hành', 3],
  ['Mạng máy tính', 3],
  ['Công nghệ phần mềm', 4],
  ['Lập trình Web', 2],
  ['Cấu trúc dữ liệu và giải thuật', 4],
  ['An toàn thông tin', 3],
  ['Quản lý dự án', 2],
  ['Toán rời rạc', 3],
  ['Chuyên đề tốt nghiệp', 1],
];

export const COURSES: Course[] = COURSE_FIXTURES.map(([title, credits], i) => ({
  courseId: `DEMO-C${String(i + 1).padStart(2, '0')}`,
  title,
  credits,
}));

/**
 * The i-th unique (student, course) pair. For one student, consecutive rounds move the course
 * by 251 mod 12 = 11, which is coprime to 12, so all 250 x 12 = 3000 pairs are distinct.
 */
export function pairAt(index: number): { studentId: string; courseId: string } {
  const student = STUDENTS[index % STUDENT_COUNT];
  const course = COURSES[(index + Math.floor(index / STUDENT_COUNT)) % COURSES.length];
  if (!student || !course || index >= STUDENTS.length * COURSES.length) {
    throw new RangeError(`no fixture pair at index ${index}`);
  }
  return { studentId: student.studentId, courseId: course.courseId };
}
