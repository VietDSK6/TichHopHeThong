import axios from '@/utils/axios';
import { apiBase } from '@/services/base/constant';

const url = `${apiBase}/runs`;

export async function getRuns(lab?: Base.TLab) {
	return (await axios.get<Base.IList<Run.IRecord>>(url, { params: { lab } })).data.items;
}

export async function getRun(runId: string) {
	return (await axios.get<Run.ISummary>(`${url}/${runId}`)).data;
}

export async function postRun(payload: Run.ICreate) {
	return (await axios.post<Run.ICreated>(url, payload)).data;
}

export async function startRun(runId: string) {
	return (await axios.post<{ state: Run.TState }>(`${url}/${runId}/start`)).data;
}

export async function cancelRun(runId: string) {
	return (await axios.post<{ state: Run.TState }>(`${url}/${runId}/cancel`)).data;
}

export async function retryPublications(runId: string) {
	return (await axios.post<{ state: Run.TState }>(`${url}/${runId}/retry-publications`)).data;
}

export async function getEvents(runId: string, params: Run.IEventQuery) {
	return (await axios.get<{ items: Run.IEvent[]; total: number }>(`${url}/${runId}/events`, { params })).data;
}

export async function getEvent(runId: string, eventId: string) {
	return (await axios.get<Run.IEventDetail>(`${url}/${runId}/events/${eventId}`)).data;
}

export const exportUrl = (runId: string, format: 'json' | 'csv') => `${url}/${runId}/export?format=${format}`;
export const streamUrl = (runId: string, afterSeq: number) => `${url}/${runId}/stream?afterSeq=${afterSeq}`;
