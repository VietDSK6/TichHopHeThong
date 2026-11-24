import { z } from 'zod';
import {
  consumerStatusSchema,
  outcomePageSchema,
  publicationPageSchema,
  publishJobSchema,
  type ConsumerStatus,
  type PublishJob,
  type PublishJobRequest,
} from '@campusflow/event-contracts';
import type { ServiceEntry } from './registry.ts';

/** Rows per pull; the largest page the internal APIs allow. */
export const PULL_PAGE = 500;

/** Expected HTTP failure from an internal service, with its status kept for decisions. */
export class UpstreamError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T extends z.ZodType>(
  schema: T,
  url: string,
  init: { method?: string; body?: unknown; timeoutMs?: number } = {},
): Promise<z.infer<T>> {
  const response = await fetch(url, {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(init.timeoutMs ?? 3_000),
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  if (!response.ok) throw new UpstreamError(response.status, await response.text());
  return schema.parse(await response.json());
}

const listSchema = z.object({ items: z.array(z.record(z.string(), z.unknown())) });
const academicHealthSchema = z.object({
  status: z.literal('ok'),
  publisherReady: z.object({ mq: z.boolean(), pubsub: z.boolean(), campus: z.boolean() }),
});

export class AcademicClient {
  readonly #url: string;
  constructor(url: string) {
    this.#url = url;
  }

  health() {
    return call(academicHealthSchema, `${this.#url}/health`);
  }
  students(limit: number, offset: number) {
    return call(listSchema, `${this.#url}/students?limit=${limit}&offset=${offset}`);
  }
  courses() {
    return call(listSchema, `${this.#url}/courses`);
  }
  createJob(request: PublishJobRequest): Promise<PublishJob> {
    return call(publishJobSchema, `${this.#url}/internal/publish-jobs`, {
      method: 'POST',
      body: request,
      timeoutMs: 10_000,
    });
  }
  job(runId: string): Promise<PublishJob> {
    return call(publishJobSchema, `${this.#url}/internal/publish-jobs/${runId}`);
  }
  cancel(runId: string): Promise<PublishJob> {
    return call(publishJobSchema, `${this.#url}/internal/publish-jobs/${runId}/cancel`, {
      method: 'POST',
    });
  }
  retry(runId: string): Promise<PublishJob> {
    return call(publishJobSchema, `${this.#url}/internal/publish-jobs/${runId}/retry`, {
      method: 'POST',
    });
  }
  publications(runId: string, cursor: number) {
    return call(
      publicationPageSchema,
      `${this.#url}/internal/publications?runId=${runId}&cursor=${cursor}&limit=${PULL_PAGE}`,
    );
  }
}

export const consumerStatus = (service: ServiceEntry): Promise<ConsumerStatus> =>
  call(consumerStatusSchema, `${service.url}/status`, { timeoutMs: 1_500 });

/** Pausing waits for in-flight work, so it gets a longer timeout than a status read. */
export const controlConsumer = (
  service: ServiceEntry,
  action: 'pause' | 'resume',
): Promise<ConsumerStatus> =>
  call(consumerStatusSchema, `${service.url}/control`, {
    method: 'POST',
    body: { action },
    timeoutMs: 8_000,
  });

export const consumerOutcomes = (service: ServiceEntry, runId: string, cursor: number) =>
  call(
    outcomePageSchema,
    `${service.url}/outcomes?runId=${runId}&cursor=${cursor}&limit=${PULL_PAGE}`,
  );

export const consumerRecord = (service: ServiceEntry, runId: string, eventId: string) =>
  call(
    z.object({ destination: z.string(), record: z.record(z.string(), z.unknown()) }),
    `${service.url}/outcomes/${runId}/${eventId}`,
  );
