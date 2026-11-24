declare namespace Run {
	export type TState = 'created' | 'publishing' | 'waiting' | 'completed' | 'partial_failed' | 'failed' | 'cancelled';

	export type TPublishState = 'pending' | 'confirmed' | 'unknown' | 'failed';

	export interface ICreate {
		lab: Base.TLab;
		count: number;
		delayMs: number;
		selection?: { studentId: string; courseId: string };
		clientRequestId?: string;
	}

	export interface ICreated {
		runId: string;
		state: TState;
		expectedDestinations: string[];
		expectedOutcomes: number;
	}

	export interface IRecord {
		runId: string;
		lab: Base.TLab;
		state: TState;
		config: { count: number; delayMs: number };
		destinations: string[];
		createdAt: string;
		startedAt: string | null;
		finishedAt: string | null;
	}

	export interface ITimings {
		firstConfirmedAt: string | null;
		lastCommitAt: string | null;
		startToLastCommitMs: number | null;
		firstConfirmToLastCommitMs: number | null;
		throughputPerSecond: number | null;
		latencyP50Ms: number | null;
		latencyP95Ms: number | null;
	}

	export interface ISummary {
		runId: string;
		lab: Base.TLab;
		state: TState;
		reason: string | null;
		config: {
			count: number;
			delayMs: number;
			residualAtStart?: boolean;
			/** Consumers as they reported themselves at start; null for one that did not answer. */
			services?: Record<string, { state?: string; prefetch?: number } | null>;
		};
		createdAt: string;
		startedAt: string | null;
		finishedAt: string | null;
		requestedEvents: number;
		pendingPublishes: number;
		confirmedEvents: number;
		failedPublishes: number;
		unknownPublishes: number;
		expectedDestinations: string[];
		destinationsAre: 'snapshot' | 'preview';
		expectedOutcomes: number;
		expectedByDestination: Record<string, number>;
		successfulOutcomes: number;
		successfulByDestination: Record<string, number>;
		workerOutcomes: Record<string, number>;
		observedFromLogs: {
			deliveryAttempts: number;
			duplicatesSkipped: number;
			rejectedAttempts: number;
			processingFailures: number;
			acksSent: number;
		};
		lastLogSeq: number;
		droppedLogRecords: number;
		telemetryIncomplete: boolean;
		timings: ITimings | null;
		queueMetrics: Lab.IQueueMetric[];
		metricsObservedAt: string | null;
		metricsStale: boolean;
	}

	export interface IEvent {
		eventId: string;
		publishState: TPublishState;
		publishAttempts: number;
		occurredAt: string;
		settledAt: string | null;
		error: string | null;
		successfulOutcomes: number;
	}

	export interface IEventQuery {
		offset: number;
		limit: number;
		search?: string;
		state?: TPublishState;
		outcome?: 'complete' | 'missing';
	}

	export interface ILog {
		seq: number;
		logId: string;
		runId: string | null;
		eventId: string | null;
		service: string;
		workerId: string | null;
		attemptId: string | null;
		stage: string;
		at: string;
		details: Record<string, unknown>;
	}

	export interface IEventDetail {
		event: Record<string, unknown>;
		publication: { state: TPublishState; attempts: number; settledAt: string | null; error: string | null };
		outcomes: {
			destination: string;
			effectId: string;
			workerId: string;
			attemptId: string;
			committedAt: string;
		}[];
		logs: ILog[];
		records: { destination: string; record: Record<string, unknown> | null; unreachable?: boolean }[];
	}
}
