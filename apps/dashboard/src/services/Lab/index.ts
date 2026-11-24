import axios, { silent } from '@/utils/axios';
import { apiBase } from '@/services/base/constant';

export async function getHealth() {
	return (await axios.get<Lab.IHealth>(`${apiBase}/health`, silent)).data;
}

export async function getTopology(lab: Base.TEventLab) {
	return (await axios.get<Lab.ITopology>(`${apiBase}/labs/${lab}/topology`, silent)).data;
}

export async function getServices(lab: Base.TEventLab) {
	return (await axios.get<Base.IList<Lab.IService>>(`${apiBase}/labs/${lab}/services`, silent)).data.items;
}

export async function controlService(lab: Base.TEventLab, id: string, action: Lab.TAction) {
	return (await axios.post<Lab.IService['status']>(`${apiBase}/labs/${lab}/services/${id}/control`, { action })).data;
}
