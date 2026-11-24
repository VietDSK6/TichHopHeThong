import { z } from 'zod';
import {
  campusEnrollmentSchema,
  campusFeeSchema,
  campusMembershipSchema,
  campusNotificationSchema,
  campusStatsSchema,
  consumerStatusSchema,
} from '@campusflow/event-contracts';
import { errorMessage } from '@campusflow/rabbitmq-client';
import { HttpError } from '@campusflow/service-kit';

/** A part of a page: either what its owner answered, or the fact that it did not answer. */
export type Part<T> = { available: true; data: T } | { available: false; reason: string };

export async function part<T>(work: Promise<T>): Promise<Part<T>> {
  try {
    return { available: true, data: await work };
  } catch (error) {
    return { available: false, reason: errorMessage(error) };
  }
}

export const mapPart = <T, U>(value: Part<T>, map: (data: T) => U): Part<U> =>
  value.available ? { available: true, data: map(value.data) } : value;

const errorBody = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
});

async function call<T extends z.ZodType>(
  source: string,
  schema: T,
  url: string,
  init: { method?: string; body?: unknown; timeoutMs?: number } = {},
): Promise<z.infer<T>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method ?? 'GET',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(init.timeoutMs ?? 2_000),
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  } catch {
    throw new HttpError(503, 'SOURCE_UNAVAILABLE', `${source} does not answer`);
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    // A business refusal keeps its meaning; a broken owner becomes "unavailable".
    const parsed = errorBody.safeParse(body);
    if (response.status < 500 && parsed.success) {
      const { code, message, details } = parsed.data.error;
      throw new HttpError(response.status, code, message, details);
    }
    throw new HttpError(503, 'SOURCE_UNAVAILABLE', `${source} answered ${response.status}`);
  }
  return schema.parse(body);
}

/** Workers of one application share a database, so any one that answers will do. */
async function anyOf<T>(urls: readonly string[], work: (url: string) => Promise<T>): Promise<T> {
  let last: unknown = new HttpError(503, 'SOURCE_UNAVAILABLE', 'No source configured');
  for (const url of urls) {
    try {
      return await work(url);
    } catch (error) {
      if (error instanceof HttpError && error.status < 500) throw error;
      last = error;
    }
  }
  throw last;
}

const list = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item) });

const studentSchema = z.object({ studentId: z.string(), displayName: z.string() });
const coursesSchema = z.object({
  items: z.array(
    z.object({
      courseId: z.string(),
      title: z.string(),
      credits: z.int(),
      enrolled: z.int(),
    }),
  ),
  semester: z.string(),
  maxCredits: z.int(),
});
const enrollmentPage = z.object({
  items: z.array(campusEnrollmentSchema),
  total: z.int(),
  queued: z.int(),
});
const feePage = z.object({
  items: z.array(campusFeeSchema),
  total: z.int(),
  totalVnd: z.int(),
  students: z.int(),
});

export interface SourceUrls {
  academic: string;
  finance: readonly string[];
  notification: string;
  analytics: string;
  lms: string;
}

const query = (values: Record<string, string | number | boolean | undefined>): string => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) params.set(key, String(value));
  }
  return params.toString();
};

/** Everything the portal reads, each from the service that owns it. No database of its own. */
export class Sources {
  readonly #urls: SourceUrls;
  constructor(urls: SourceUrls) {
    this.#urls = urls;
  }

  async messagingReady(): Promise<boolean> {
    const health = await call(
      'Academic',
      z.object({ publisherReady: z.object({ campus: z.boolean() }) }),
      `${this.#urls.academic}/health`,
    );
    return health.publisherReady.campus;
  }
  students() {
    return call('Academic', list(studentSchema), `${this.#urls.academic}/students?limit=500`);
  }
  courses() {
    return call('Academic', coursesSchema, `${this.#urls.academic}/campus/courses`);
  }
  enrollments(filter: {
    studentId?: string;
    queuedOnly?: boolean;
    limit?: number;
    offset?: number;
  }) {
    return call(
      'Academic',
      enrollmentPage,
      `${this.#urls.academic}/campus/enrollments?${query(filter)}`,
    );
  }
  enrollmentsByEvents(eventIds: string[]) {
    return call(
      'Academic',
      list(campusEnrollmentSchema),
      `${this.#urls.academic}/campus/enrollments/by-events`,
      { method: 'POST', body: { eventIds } },
    );
  }
  /** Longer timeout: Academic may be waiting for a publisher confirm. */
  enroll(body: { studentId: string; courseId: string; clientRequestId: string }) {
    return call('Academic', campusEnrollmentSchema, `${this.#urls.academic}/campus/enrollments`, {
      method: 'POST',
      body,
      timeoutMs: 8_000,
    });
  }

  fees(filter: { studentId?: string; limit?: number; offset?: number }) {
    return anyOf(this.#urls.finance, (url) =>
      call('Finance', feePage, `${url}/campus/fees?${query(filter)}`),
    );
  }
  async pricePerCreditVnd(): Promise<number> {
    const status = await anyOf(this.#urls.finance, (url) =>
      call('Finance', consumerStatusSchema, `${url}/status`),
    );
    return z.int().positive().parse(status.config['pricePerCreditVnd']);
  }

  notifications(studentId: string) {
    return call(
      'Notification',
      list(campusNotificationSchema),
      `${this.#urls.notification}/campus/notifications?${query({ studentId })}`,
    );
  }
  markRead(notificationId: string, studentId: string) {
    return call(
      'Notification',
      z.object({ notificationId: z.string() }),
      `${this.#urls.notification}/campus/notifications/${notificationId}/read`,
      { method: 'POST', body: { studentId } },
    );
  }

  memberships(studentId: string) {
    return call(
      'LMS',
      list(campusMembershipSchema),
      `${this.#urls.lms}/campus/memberships?${query({ studentId })}`,
    );
  }

  stats() {
    return call('Analytics', campusStatsSchema, `${this.#urls.analytics}/campus/stats`);
  }
}
