import { useIntl, useModel } from '@umijs/max';
import { Alert } from 'antd';

/** Global connection problems, with what to do about them. */
const StaleBanner = () => {
	const intl = useIntl();
	const { health, apiDown } = useModel('health');
	const problem = apiDown
		? 'api'
		: health?.brokerManagement === 'unreachable'
			? 'broker'
			: health?.academic === 'unreachable'
				? 'academic'
				: undefined;
	if (!problem) return null;
	return (
		<Alert
			role='alert'
			type='error'
			showIcon
			style={{ marginBottom: 12 }}
			message={intl.formatMessage({ id: `banner.${problem}.title` })}
			description={intl.formatMessage({ id: `banner.${problem}.description` })}
		/>
	);
};

export default StaleBanner;
