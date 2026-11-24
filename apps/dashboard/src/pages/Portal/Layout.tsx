import ErrorBoundary from '@/components/ErrorBoundary';
import { usePolling } from '@/hooks/usePolling';
import { getOverview } from '@/services/Portal';
import { ExperimentOutlined, UserSwitchOutlined } from '@ant-design/icons';
import { history, Link, Navigate, Outlet, SelectLang, useIntl, useLocation, useModel } from '@umijs/max';
import { Alert, Badge, Button, Space } from 'antd';
import './components/portal.less';

const MENU: Record<Portal.TRole['kind'], { path: string; id: string }[]> = {
	student: [
		{ path: '/portal/student', id: 'mine' },
		{ path: '/portal/student/register', id: 'register' },
		{ path: '/portal/student/notifications', id: 'notifications' },
	],
	finance: [{ path: '/portal/finance', id: 'finance' }],
	training: [{ path: '/portal/training', id: 'training' }],
};

/** Frame of the portal: who is acting, where they can go, and whether anything is down. */
const PortalLayout = () => {
	const intl = useIntl();
	const { pathname } = useLocation();
	const { role, choose } = useModel('portal');
	const { health, apiDown } = useModel('health');
	const studentId = role?.kind === 'student' ? role.studentId : undefined;
	const overview = usePolling(() => getOverview(studentId ?? ''), 5_000, !!studentId);
	const t = (id: string, values?: Record<string, string>) => intl.formatMessage({ id: `portal.${id}` }, values);

	const path = pathname.replace(/\/+$/, '');
	const home = path === '/portal';
	const allowed = role ? MENU[role.kind].some((item) => item.path === path) : false;
	if (!home && !allowed) return <Navigate to={role ? (MENU[role.kind][0]?.path ?? '/portal') : '/portal'} replace />;

	const notifications = overview.data?.notifications;
	const unread = notifications?.available ? notifications.data.filter((item) => !item.readAt).length : 0;
	const interrupted = health?.brokerManagement === 'unreachable' || health?.academic === 'unreachable';

	return (
		<div className='portal-root'>
			<header className='portal-header'>
				<Link to='/portal' className='app-title'>
					CampusFlow
				</Link>
				{role && !home ? (
					<nav aria-label={t('nav')}>
						<ul>
							{MENU[role.kind].map((item) => (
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
				) : (
					<span style={{ flex: 1 }} />
				)}
				<Space wrap>
					{role && !home && (
						<>
							<span>{studentId ?? t(`role.${role.kind}`)}</span>
							<Button
								icon={<UserSwitchOutlined />}
								onClick={() => {
									choose(undefined);
									history.push('/portal');
								}}
							>
								{t('switchRole')}
							</Button>
						</>
					)}
					<Button icon={<ExperimentOutlined />} onClick={() => history.push('/dashboard')}>
						{t('lab')}
					</Button>
					<SelectLang />
				</Space>
			</header>
			<main className='portal-main'>
				{apiDown ? (
					<Alert
						role='alert'
						type='error'
						showIcon
						style={{ marginBottom: 12 }}
						message={t('apiDown.title')}
						description={t('apiDown.description')}
					/>
				) : (
					interrupted && (
						<Alert
							role='alert'
							type='warning'
							showIcon
							style={{ marginBottom: 12 }}
							message={t('interrupted.title')}
							description={t('interrupted.description')}
						/>
					)
				)}
				<ErrorBoundary>
					<Outlet />
				</ErrorBoundary>
			</main>
		</div>
	);
};

export default PortalLayout;
