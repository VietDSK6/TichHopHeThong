import { signOut } from '@/utils/auth';
import { LogoutOutlined } from '@ant-design/icons';
import { useIntl } from '@umijs/max';
import { App, Button } from 'antd';
import { useState } from 'react';

/** Ends the shared session of every portal. Says so when the SSO cannot be reached. */
const SignOutButton = () => {
	const intl = useIntl();
	const { message } = App.useApp();
	const [leaving, setLeaving] = useState(false);

	const leave = () => {
		setLeaving(true);
		signOut().catch(() => {
			setLeaving(false);
			void message.error(intl.formatMessage({ id: 'auth.signOutFailed' }));
		});
	};

	return (
		<Button icon={<LogoutOutlined />} loading={leaving} onClick={leave}>
			{intl.formatMessage({ id: 'auth.signOut' })}
		</Button>
	);
};

export default SignOutButton;
