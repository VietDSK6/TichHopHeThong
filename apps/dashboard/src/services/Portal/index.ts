import axios, { silent } from '@/utils/axios';

const url = '/api/portal/v1';

export async function getStudents() {
	return (await axios.get<Base.IList<Academic.IStudent>>(`${url}/students`)).data.items;
}

export async function getCatalog() {
	return (await axios.get<Portal.ICatalog>(`${url}/courses`, silent)).data;
}

export async function getOverview(studentId: string) {
	return (await axios.get<Portal.IOverview>(`${url}/students/${studentId}/overview`, silent)).data;
}

export async function postEnrollment(studentId: string, payload: { courseId: string; clientRequestId: string }) {
	return (await axios.post<Portal.IEnrollment>(`${url}/students/${studentId}/enrollments`, payload)).data;
}

export async function postRead(studentId: string, notificationId: string) {
	await axios.post(`${url}/students/${studentId}/notifications/${notificationId}/read`);
}

export async function getFees(params: { studentId?: string; limit: number; offset: number }) {
	return (await axios.get<Portal.IFeePage>(`${url}/finance/fees`, { params, ...silent })).data;
}

export async function getTraining() {
	return (await axios.get<Portal.ITraining>(`${url}/training/stats`, silent)).data;
}

export async function getRecentEnrollments(params: { limit: number; offset: number; queuedOnly: boolean }) {
	return (
		await axios.get<{ items: Portal.IEnrollment[]; total: number; queued: number }>(`${url}/training/enrollments`, {
			params,
			...silent,
		})
	).data;
}

export async function getStatus() {
	return (await axios.get<Portal.IStatus>(`${url}/status`, silent)).data;
}
