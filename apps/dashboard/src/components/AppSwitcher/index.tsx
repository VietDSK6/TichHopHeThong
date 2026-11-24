import { getSite } from '@/utils/auth';
import { AppstoreOutlined } from '@ant-design/icons';
import { useIntl } from '@umijs/max';
import { Button, Dropdown } from 'antd';
import React from 'react';

/** Other portals of the same SSO. Opening one needs no new login, only the right role. */
const AppSwitcher: React.FC = () => {
	const intl = useIntl();
	const site = getSite();
	return (
		<Dropdown
			trigger={['click']}
			menu={{
				selectedKeys: [site.portal],
				items: site.portals.map((portal) => ({
					key: portal.id,
					label: (
						<a href={portal.url} aria-current={portal.id === site.portal ? 'true' : undefined}>
							{intl.formatMessage({ id: `site.${portal.id}` })}
						</a>
					),
				})),
			}}
		>
			<Button icon={<AppstoreOutlined />}>{intl.formatMessage({ id: 'auth.switch' })}</Button>
		</Dropdown>
	);
};

export default AppSwitcher;
