import AppSwitcher from '@/components/AppSwitcher';
import SignOutButton from '@/components/SignOutButton';
import { getSite, portalOf, signIn } from '@/utils/auth';
import { useIntl, useModel } from '@umijs/max';
import { Alert, Button, Result, Space, Spin } from 'antd';
import React, { useEffect, useState } from 'react';

/** Lets signed-in people with the portal's role through. The APIs enforce the same rules. */
const AuthGate: React.FC<React.PropsWithChildren> = ({ children }) => {
	const intl = useIntl();
	const { user, username, roles } = useModel('auth');
	const [failed, setFailed] = useState(false);
	const site = getSite();
	const portal = portalOf(site.portal);
	const signedIn = !!user;
	const t = (id: string, values?: Record<string, string>) => intl.formatMessage({ id: `auth.${id}` }, values);

	useEffect(() => {
		if (site.authMode === 'required' && user === null && !failed) signIn().catch(() => setFailed(true));
	}, [site.authMode, user, failed]);

	if (site.authMode === 'off') {
		return (
			<>
				<Alert type='error' banner role='alert' message={t('off')} style={{ marginBottom: 12 }} />
				{children}
			</>
		);
	}
	if (failed) {
		return (
			<Result
				status='warning'
				title={<h1 id='content'>{t('unavailable.title')}</h1>}
				subTitle={t('unavailable.description')}
				extra={
					<Button type='primary' onClick={() => setFailed(false)}>
						{t('retry')}
					</Button>
				}
			/>
		);
	}
	if (!signedIn) {
		return (
			<div style={{ display: 'grid', placeItems: 'center', minHeight: 240 }}>
				<Spin tip={t('redirecting')}>
					<div style={{ width: 240, height: 80 }} />
				</Spin>
			</div>
		);
	}
	if (portal && !roles.includes(portal.role)) {
		return (
			<Result
				status='403'
				title={<h1 id='content'>{t('denied.title')}</h1>}
				subTitle={t('denied.description', {
					user: username ?? '',
					portal: intl.formatMessage({ id: `site.${portal.id}` }),
				})}
				extra={
					<Space wrap>
						<AppSwitcher />
						<SignOutButton />
					</Space>
				}
			/>
		);
	}
	return children;
};

export default AuthGate;
