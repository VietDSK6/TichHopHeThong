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

declare namespace Site {
	export type TPortal = 'lab' | 'student' | 'finance' | 'training';

	export interface IPortal {
		id: TPortal;
		clientId: string;
		role: string;
		url: string;
	}

	export interface IConfig {
		portal: TPortal;
		authority: string;
		authMode: 'required' | 'off';
		portals: IPortal[];
	}
}
