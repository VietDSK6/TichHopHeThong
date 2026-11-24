import PageCard from '@/components/PageCard';
import { usePolling } from '@/hooks/usePolling';
import { getOverview, postRead } from '@/services/Portal';
import { formatMoment } from '@/utils/portal';
import { useIntl, useModel } from '@umijs/max';
import { Button, Empty, Skeleton, Tag } from 'antd';
import { useState } from 'react';
import PortalPage from '../components/PortalPage';
import Unavailable from '../components/Unavailable';

const NotificationsPage = () => {
	const intl = useIntl();
	const { role } = useModel('portal');
	const studentId = role?.kind === 'student' ? role.studentId : '';
	const { data, failed, reload } = usePolling(() => getOverview(studentId), 4_000, !!studentId);
	const [marking, setMarking] = useState<string>();
	const t = (id: string) => intl.formatMessage({ id: `portal.notifications.${id}` });
	const part = data?.notifications;

	const mark = async (notificationId: string) => {
		setMarking(notificationId);
		try {
			await postRead(studentId, notificationId);
		} catch {
			// The HTTP layer already showed the reason.
		} finally {
			setMarking(undefined);
			reload();
		}
	};

	return (
		<PortalPage id='portal.notifications'>
			<PageCard title={t('list')}>
				{!data && !failed && <Skeleton active />}
				{((!data && failed) || (part && !part.available)) && <Unavailable source='Notification' />}
				{part?.available && part.data.length === 0 && <Empty description={t('none')} />}
				{part?.available && part.data.length > 0 && (
					<ul className='notification-list'>
						{part.data.map((item) => (
							<li key={item.notificationId} className='notification-item'>
								<div>
									{item.readAt ? <span>{item.title}</span> : <b>{item.title}</b>}{' '}
									{!item.readAt && <Tag color='processing'>{t('new')}</Tag>}
									<div>{item.body}</div>
									<div className='text-muted'>{formatMoment(item.createdAt)}</div>
								</div>
								{!item.readAt && (
									<Button
										aria-label={`${t('mark')}: ${item.title}`}
										loading={marking === item.notificationId}
										onClick={() => void mark(item.notificationId)}
									>
										{t('mark')}
									</Button>
								)}
							</li>
						))}
					</ul>
				)}
			</PageCard>
		</PortalPage>
	);
};

export default NotificationsPage;
