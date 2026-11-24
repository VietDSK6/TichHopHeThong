import PageCard from '@/components/PageCard';
import StatisticsCard from '@/components/StatisticsCard';
import { usePolling } from '@/hooks/usePolling';
import { getCatalog, getOverview } from '@/services/Portal';
import { formatCount } from '@/utils/format';
import { formatMoment, formatVnd, hasPending, stepOf } from '@/utils/portal';
import { history, useIntl, useModel } from '@umijs/max';
import { Alert, Button, Empty, Skeleton, Space } from 'antd';
import { useEffect, useState } from 'react';
import PortalPage from '../components/PortalPage';
import Steps from '../components/Steps';
import Unavailable from '../components/Unavailable';

const StudentPage = () => {
	const intl = useIntl();
	const { role } = useModel('portal');
	const studentId = role?.kind === 'student' ? role.studentId : '';
	const [pending, setPending] = useState(false);
	const { data, failed } = usePolling(() => getOverview(studentId), pending ? 1_000 : 4_000, !!studentId);
	const catalog = usePolling(getCatalog, 30_000);
	const t = (id: string, values?: Record<string, string>) => intl.formatMessage({ id: `portal.student.${id}` }, values);

	const enrollments = data?.enrollments.available ? data.enrollments.data : undefined;
	const fees = data?.fees.available ? data.fees.data : undefined;
	const lms = data?.lms.available ? data.lms.data : undefined;
	const credits = enrollments?.reduce((total, item) => total + item.credits, 0);
	const queued = enrollments?.filter((item) => item.delivery === 'queued').length ?? 0;

	const anyPending =
		!!data &&
		!!enrollments &&
		hasPending(
			enrollments.flatMap((item) => [
				stepOf(item, data.fees.available ? { available: true, data: data.fees.data.items } : { available: false }),
				stepOf(item, data.notifications),
				stepOf(item, data.lms),
			]),
		);
	useEffect(() => setPending(anyPending), [anyPending]);

	return (
		<PortalPage
			id='portal.student'
			extra={
				<Button type='primary' onClick={() => history.push('/portal/student/register')}>
					{t('register')}
				</Button>
			}
		>
			{!data && !failed && <Skeleton active />}
			{!data && failed && <Unavailable source='portal-api' />}
			{data && (
				<Space direction='vertical' size='middle' style={{ width: '100%' }}>
					{failed && <Alert type='warning' showIcon message={t('old')} />}
					{queued > 0 && <Alert type='warning' showIcon message={t('queued', { count: String(queued) })} />}
					<StatisticsCard
						data={[
							{ title: t('courses'), value: formatCount(enrollments?.length) },
							{
								title: t('credits'),
								value: `${formatCount(credits)}/${formatCount(catalog.data?.maxCredits)}`,
							},
							{
								title: t('fees'),
								value: formatVnd(fees?.totalVnd),
								note: fees ? t('unpaid') : t('unknown'),
							},
							{ title: t('lms'), value: formatCount(lms?.length), note: lms ? undefined : t('unknown') },
						]}
					/>
					{!data.enrollments.available && <Unavailable source='Academic' />}
					{!data.fees.available && <Unavailable source='Finance' />}
					{!data.notifications.available && <Unavailable source='Notification' />}
					{!data.lms.available && <Unavailable source='LMS' />}
					{enrollments?.length === 0 && (
						<Empty description={t('none')}>
							<Button type='primary' onClick={() => history.push('/portal/student/register')}>
								{t('registerFirst')}
							</Button>
						</Empty>
					)}
					{enrollments?.map((item) => {
						const fee = fees?.items.find((candidate) => candidate.eventId === item.eventId);
						return (
							<PageCard key={item.enrollmentId} title={`${item.courseId} · ${item.courseTitle}`}>
								<p>
									{t('line', { credits: String(item.credits), at: formatMoment(item.enrolledAt) })}
									{fee && <> · {formatVnd(fee.amountVnd)}</>}
								</p>
								<Steps enrollment={item} overview={data} />
							</PageCard>
						);
					})}
				</Space>
			)}
		</PortalPage>
	);
};

export default StudentPage;
