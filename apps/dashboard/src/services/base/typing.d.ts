declare namespace Base {
	export interface IList<T> {
		items: T[];
	}

	export interface IError {
		error: { code: string; message: string; details?: unknown };
	}

	export type TLab = 'mq' | 'pubsub';

	/** Also the portal, which can be observed and paused but has no runs. */
	export type TEventLab = TLab | 'campus';
}
