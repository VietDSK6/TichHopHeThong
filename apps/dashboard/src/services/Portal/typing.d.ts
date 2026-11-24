declare namespace Portal {
	/** What an owner answered, or that it did not answer. Unavailable is never an empty list. */
	export type IPart<T> = { available: true; data: T } | { available: false; reason: string };

	export interface ICourse {
		courseId: string;
		title: string;
		credits: number;
		enrolled: number;
	}

	export interface ICatalog {
		items: ICourse[];
		semester: string;
		maxCredits: number;
		/** Owned by Finance; null while Finance does not answer. */
		pricePerCreditVnd: number | null;
	}

	export interface IEnrollment {
		enrollmentId: string;
		eventId: string;
		studentId: string;
		studentName: string;
		courseId: string;
		courseTitle: string;
		credits: number;
		semester: string;
		enrolledAt: string;
		delivery: 'confirmed' | 'queued';
		attempts: number;
		deliveryError: string | null;
	}

	export interface IFee {
		feeId: string;
		eventId: string;
		studentId: string;
		amountVnd: number;
		status: 'UNPAID';
		createdAt: string;
		studentName?: string | null;
		courseId?: string | null;
		courseTitle?: string | null;
		credits?: number | null;
	}

	export interface INotification {
		notificationId: string;
		eventId: string;
		title: string;
		body: string;
		createdAt: string;
		readAt: string | null;
	}

	export interface IMembership {
		memberId: string;
		eventId: string;
		courseId: string;
		createdAt: string;
	}

	export interface IOverview {
		enrollments: IPart<IEnrollment[]>;
		fees: IPart<{ items: IFee[]; totalVnd: number }>;
		notifications: IPart<INotification[]>;
		lms: IPart<IMembership[]>;
		observedAt: string;
	}

	export interface IFeePage {
		items: IFee[];
		total: number;
		totalVnd: number;
		students: number;
		academicAvailable: boolean;
	}

	export interface ITraining {
		stats: IPart<{ total: number; courses: { courseId: string; registrations: number }[] }>;
		courses: IPart<ICourse[]>;
	}

	export interface IStatus {
		/** Can Academic hand events to the broker right now? */
		messaging: boolean;
	}
}
