declare namespace Academic {
	export interface IStudent {
		studentId: string;
		displayName: string;
	}

	export interface ICourse {
		courseId: string;
		title: string;
		credits: number;
	}
}
