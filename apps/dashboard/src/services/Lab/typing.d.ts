declare namespace Lab {
	/** null means not known right now. It is never shown as zero. */
	export interface IQueueMetric {
		queue: string;
		ready: number | null;
		unacked: number | null;
		consumers: number | null;
	}

	export interface ITopology {
		lab: Base.TEventLab;
		vhost: string;
		exchange: string;
		exchangeType: string;
		boundQueues: string[];
		destinations: string[];
		missingQueues: string[];
		queueMetrics: IQueueMetric[];
		observedAt: string | null;
		stale: boolean;
	}

	export type TConsumerState =
		'starting' | 'consuming' | 'draining' | 'paused' | 'paused_error' | 'disconnected' | 'stopped';

	export interface IService {
		id: string;
		destination: string;
		optional: boolean;
		reachable: boolean;
		status: {
			service: string;
			workerId: string;
			queue: string;
			state: TConsumerState;
			inFlight: number;
			prefetch: number;
			lastError: string | null;
		} | null;
	}

	export interface IHealth {
		status: 'ok' | 'degraded';
		academic: 'unreachable' | { publisherReady: { mq: boolean; pubsub: boolean; campus: boolean } };
		brokerManagement: 'ok' | 'unreachable';
	}

	export type TAction = 'pause' | 'resume';
}
