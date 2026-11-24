import AppSwitcher from '@/components/AppSwitcher';
import SignOutButton from '@/components/SignOutButton';
import AuthGate from '@/components/AuthGate';
import ErrorBoundary from '@/components/ErrorBoundary';
import { usePolling } from '@/hooks/usePolling';
import { getOverview, getStatus } from '@/services/Portal';
import { getSite } from '@/utils/auth';
import { Link, Navigate, Outlet, SelectLang, useIntl, useLocation, useModel } from '@umijs/max';
import { Alert, Badge, Space } from 'antd';
import './components/portal.less';

const MENU: Record<Exclude<Site.TPortal, 'lab'>, { path: string; id: string }[]> = {
	student: [
		{ path: '/portal/student', id: 'mine' },
		{ path: '/portal/student/register', id: 'register' },
		{ path: '/portal/student/notifications', id: 'notifications' },
	],
	finance: [{ path: '/portal/finance', id: 'finance' }],
	training: [{ path: '/portal/training', id: 'training' }],
};

/** Connection problems of the integration behind the portal. Needs a signed-in person. */
const StatusBanner = () => {
	const intl = useIntl();
	// Rendered inside the gate only, so nobody asks before signing in.
	const { data, failed } = usePolling(getStatus, 4_000);
	const kind = failed ? 'apiDown' : data && !data.messaging ? 'interrupted' : undefined;
	if (!kind) return null;
	return (
		<Alert
			role='alert'
			type={kind === 'apiDown' ? 'error' : 'warning'}
			showIcon
			style={{ marginBottom: 12 }}
			message={intl.formatMessage({ id: `portal.${kind}.title` })}
			description={intl.formatMessage({ id: `portal.${kind}.description` })}
		/>
	);
};

/** Frame of one portal: who is signed in, where they can go, and the other portals. */
const PortalLayout = () => {
	const intl = useIntl();
	const { pathname } = useLocation();
	const site = getSite();
	const { user, username, studentId } = useModel('auth');
	const isStudent = site.portal === 'student' && !!user && !!studentId;
	const overview = usePolling(() => getOverview(studentId), 5_000, isStudent);
	const t = (id: string, values?: Record<string, string>) => intl.formatMessage({ id: `portal.${id}` }, values);

	if (site.portal === 'lab') return <Navigate to='/' replace />;
	const menu = MENU[site.portal];
	const path = pathname.replace(/\/+$/, '');
	if (!menu.some((item) => item.path === path)) return <Navigate to={`/portal/${site.portal}`} replace />;

	const notifications = overview.data?.notifications;
	const unread = notifications?.available ? notifications.data.filter((item) => !item.readAt).length : 0;

	return (
		<div className='portal-root'>
			<header className='portal-header'>
				<Link to={`/portal/${site.portal}`} className='app-title'>
					CampusFlow · {intl.formatMessage({ id: `site.${site.portal}` })}
				</Link>
				<nav aria-label={t('nav')}>
					<ul>
						{menu.map((item) => (
							<li key={item.path}>
								<Link to={item.path} aria-current={item.path === path ? 'page' : undefined}>
									{t(`menu.${item.id}`)}
									{item.id === 'notifications' && unread > 0 && (
										<>
											{' '}
											<Badge count={unread} size='small' title='' color='#a8071a' />
											<span className='visually-hidden'>{t('unread', { count: String(unread) })}</span>
										</>
									)}
								</Link>
							</li>
						))}
					</ul>
				</nav>
				<Space wrap>
					{username && <span>{username}</span>}
					<AppSwitcher />
					{user && <SignOutButton />}
					<SelectLang />
				</Space>
			</header>
			<main className='portal-main'>
				<ErrorBoundary>
					<AuthGate>
						<StatusBanner />
						<Outlet />
					</AuthGate>
				</ErrorBoundary>
			</main>
		</div>
	);
};

export default PortalLayout;
