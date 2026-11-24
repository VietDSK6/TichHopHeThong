import { useIntl } from '@umijs/max';
import { Flex, Typography } from 'antd';
import React from 'react';

/** Page title (the only h1) with a one-line description and optional actions. */
const PageHeader: React.FC<{ id: string; extra?: React.ReactNode }> = ({ id, extra }) => {
	const intl = useIntl();
	return (
		<Flex justify='space-between' align='start' wrap gap={8} style={{ marginBottom: 12 }}>
			<div>
				<h1 id='content' tabIndex={-1} style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>
					{intl.formatMessage({ id: `${id}.title` })}
				</h1>
				<Typography.Text className='text-muted'>{intl.formatMessage({ id: `${id}.description` })}</Typography.Text>
			</div>
			{extra}
		</Flex>
	);
};

export default PageHeader;
