import { getManager, safeReturnTo } from '@/utils/auth';
import { history, useIntl } from '@umijs/max';
import { Button, Result, Spin } from 'antd';
import { useEffect, useRef, useState } from 'react';

/** Where the SSO sends people back. The code can be used once, so this must run once. */
const CallbackPage = () => {
	const intl = useIntl();
	const started = useRef(false);
	const [failed, setFailed] = useState(false);

	useEffect(() => {
		if (started.current) return;
		started.current = true;
		getManager()
			?.signinRedirectCallback()
			.then(
				(user) => history.replace(safeReturnTo((user.state as { returnTo?: unknown } | undefined)?.returnTo)),
				() => setFailed(true),
			);
	}, []);

	if (!failed) return <Spin fullscreen />;
	return (
		<main>
			<Result
				status='warning'
				title={<h1 id='content'>{intl.formatMessage({ id: 'auth.callbackFailed' })}</h1>}
				extra={
					<Button type='primary' href='/'>
						{intl.formatMessage({ id: 'auth.retry' })}
					</Button>
				}
			/>
		</main>
	);
};

export default CallbackPage;
