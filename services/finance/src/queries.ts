import { z } from 'zod';
import { CAMPUS_PERIOD_ID, type CampusFee } from '@campusflow/event-contracts';
import { validate, type Database, type Express } from '@campusflow/service-kit';

const query = z.object({
  studentId: z.string().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

/** Read-only view of Finance's own fees for the portal. */
export function campusRoutes(app: Express, db: Database): void {
  app.get('/campus/fees', (req, res) => {
    const { studentId = null, limit, offset } = validate(query, req.query);
    const where = 'run_id = ? AND (? IS NULL OR student_id = ?)';
    const params = [CAMPUS_PERIOD_ID, studentId, studentId];
    const totals = db
      .prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(amount_vnd), 0) AS amount,
           COUNT(DISTINCT student_id) AS students FROM tuition_fees WHERE ${where}`,
      )
      .get(...params);
    const items = db
      .prepare(
        `SELECT * FROM tuition_fees WHERE ${where} ORDER BY created_at DESC, rowid DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset)
      .map((row): CampusFee => ({
        feeId: String(row['fee_id']),
        eventId: String(row['event_id']),
        studentId: String(row['student_id']),
        amountVnd: Number(row['amount_vnd']),
        status: 'UNPAID',
        createdAt: String(row['created_at']),
      }));
    res.json({
      items,
      total: Number(totals?.['n'] ?? 0),
      totalVnd: Number(totals?.['amount'] ?? 0),
      students: Number(totals?.['students'] ?? 0),
    });
  });
}
