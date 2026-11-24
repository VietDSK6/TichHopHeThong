import '@ant-design/v5-patch-for-react-19';
import { getIntl } from '@umijs/max';
import { notification } from 'antd';
import axiosBase, { type AxiosError, type AxiosRequestConfig } from 'axios';

/** Background polling: the page shows a stale state instead of a notification per failure. */
export const silent = { silent: true } as AxiosRequestConfig & { silent: boolean };

const axios = axiosBase.create({ timeout: 15_000 });

axios.interceptors.response.use(undefined, (error: AxiosError<Base.IError>) => {
	const config = error.config as (AxiosRequestConfig & { silent?: boolean }) | undefined;
	if (!config?.silent) {
		const body = error.response?.data?.error;
		const intl = getIntl();
		notification.error({
			message: body
				? intl.formatMessage({ id: 'global.error.title' })
				: intl.formatMessage({ id: 'global.error.network' }),
			// Known business codes have a translation; anything else shows the API's own words.
			description: intl.messages[`error.${body?.code}`]
				? intl.formatMessage({ id: `error.${body?.code}` })
				: (body?.message ?? error.message),
		});
	}
	return Promise.reject(error);
});

export default axios;
