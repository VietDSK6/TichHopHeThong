import axios from '@/utils/axios';
import { apiBase } from '@/services/base/constant';

export async function getStudents() {
	return (await axios.get<Base.IList<Academic.IStudent>>(`${apiBase}/students`, { params: { limit: 500 } })).data.items;
}

export async function getCourses() {
	return (await axios.get<Base.IList<Academic.ICourse>>(`${apiBase}/courses`)).data.items;
}
