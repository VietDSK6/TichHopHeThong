/** Text and color always come together, so a state is never shown by color alone. */
export const RUN_STATE_COLOR: Record<Run.TState, string> = {
	created: 'default',
	publishing: 'processing',
	waiting: 'warning',
	completed: 'success',
	partial_failed: 'error',
	failed: 'error',
	cancelled: 'default',
};

export const PUBLISH_STATE_COLOR: Record<Run.TPublishState, string> = {
	pending: 'default',
	confirmed: 'success',
	unknown: 'warning',
	failed: 'error',
};

export const ACTIVE_STATES: Run.TState[] = ['publishing', 'waiting'];
export const RETRYABLE_STATES: Run.TState[] = ['waiting', 'partial_failed', 'failed'];

export const COUNT_OPTIONS = [1, 10, 100, 1000];
export const DELAY_OPTIONS = [0, 100, 300, 1000];

export const isActive = (state?: Run.TState): boolean => !!state && ACTIVE_STATES.includes(state);
