import { useIntl } from '@umijs/max';
import { Alert } from 'antd';
import React from 'react';

/** An owner did not answer: say so instead of showing an empty list. */
const Unavailable: React.FC<{ source: string }> = ({ source }) => {
	const intl = useIntl();
	return (
		<Alert
			type='warning'
			showIcon
			style={{ marginBottom: 8 }}
			message={intl.formatMessage({ id: 'portal.unavailable' }, { source })}
		/>
	);
};

export default Unavailable;
