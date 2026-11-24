export type TServiceState = Lab.TConsumerState | 'unreachable' | 'not_started';

export const SERVICE_STATE_COLOR: Record<TServiceState, string> = {
	starting: 'processing',
	consuming: 'success',
	draining: 'processing',
	paused: 'warning',
	paused_error: 'error',
	disconnected: 'error',
	stopped: 'default',
	unreachable: 'error',
	not_started: 'default',
};

/** An optional service that does not answer was probably never started: not an error. */
export const serviceState = (service: Lab.IService): TServiceState => {
	if (service.status) return service.status.state;
	return service.optional ? 'not_started' : 'unreachable';
};
