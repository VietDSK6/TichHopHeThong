import axios from './axios';

/** Downloads need the access token too, so a plain link is not enough. */
export async function download(url: string): Promise<void> {
	const response = await axios.get<Blob>(url, { responseType: 'blob' });
	const name = /filename="?([^";]+)"?/.exec(String(response.headers['content-disposition']))?.[1] ?? 'campusflow';
	const link = document.createElement('a');
	link.href = URL.createObjectURL(response.data);
	link.download = name;
	link.click();
	URL.revokeObjectURL(link.href);
}
