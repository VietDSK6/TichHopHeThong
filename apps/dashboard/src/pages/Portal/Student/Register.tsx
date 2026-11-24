import PageCard from '@/components/PageCard';
import TableBase from '@/components/Table';
import { usePolling } from '@/hooks/usePolling';
import { getCatalog, getOverview, postEnrollment } from '@/services/Portal';
import { formatCount } from '@/utils/format';
import { formatVnd } from '@/utils/portal';
import { CheckCircleOutlined } from '@ant-design/icons';
import { Link, useIntl, useModel } from '@umijs/max';
import { Alert, App, Button, Popconfirm, Skeleton, Tag } from 'antd';
import { useRef, useState } from 'react';
import PortalPage from '../components/PortalPage';
import Unavailable from '../components/Unavailable';

const RegisterPage = () => {
	const intl = useIntl();
	const { message } = App.useApp();
	const { role } = useModel('portal');
	const studentId = role?.kind === 'student' ? role.studentId : '';
	const catalog = usePolling(getCatalog, 5_000);
	const overview = usePolling(() => getOverview(studentId), 5_000, !!studentId);
	const [submitting, setSubmitting] = useState<string>();
	// One request ID per intended enrollment: repeating it after a lost answer is harmless.
	const requestIds = useRef(new Map<string, string>());
	const t = (id: string, values?: Record<string, string>) =>
		intl.formatMessage({ id: `portal.register.${id}` }, values);

	const enrollments = overview.data?.enrollments;
	const mine = enrollments?.available ? enrollments.data : undefined;
	const taken = mine?.reduce((total, item) => total + item.credits, 0);
	const limit = catalog.data?.maxCredits;
	const price = catalog.data?.pricePerCreditVnd ?? null;

	const enroll = async (course: Portal.ICourse) => {
		const clientRequestId = requestIds.current.get(course.courseId) ?? crypto.randomUUID();
		requestIds.current.set(course.courseId, clientRequestId);
		setSubmitting(course.courseId);
		try {
			const result = await postEnrollment(studentId, { courseId: course.courseId, clientRequestId });
			requestIds.current.delete(course.courseId);
			if (result.delivery === 'confirmed') void message.success(t('done', { course: course.title }));
			else void message.warning(t('saved', { course: course.title }));
		} catch {
			// The HTTP layer already showed the reason; the request ID is kept for a retry.
		} finally {
			setSubmitting(undefined);
			overview.reload();
			catalog.reload();
		}
	};

	return (
		<PortalPage id='portal.register'>
			{!catalog.data && !catalog.failed && <Skeleton active />}
			{!catalog.data && catalog.failed && <Unavailable source='Academic' />}
			{catalog.data && (
				<PageCard title={t('list', { semester: catalog.data.semester })}>
					{catalog.failed && <Unavailable source='Academic' />}
					{enrollments && !enrollments.available && <Unavailable source='Academic' />}
					{price === null && <Unavailable source='Finance' />}
					<p>
						{t('credits', { taken: formatCount(taken), limit: formatCount(limit) })}{' '}
						<Link to='/portal/student'>{t('mine')}</Link>
					</p>
					<TableBase<Portal.ICourse>
						name={t('table')}
						rowKey='courseId'
						dataSource={catalog.data.items}
						columns={[
							{ title: t('code'), dataIndex: 'courseId', width: 110, rowScope: 'row' },
							{ title: t('course'), dataIndex: 'title', width: 280 },
							{ title: t('creditColumn'), dataIndex: 'credits', width: 80, align: 'right' },
							{
								title: t('fee'),
								key: 'fee',
								width: 150,
								align: 'right',
								render: (_, course) => formatVnd(price === null ? null : course.credits * price),
							},
							{ title: t('enrolled'), dataIndex: 'enrolled', width: 110, align: 'right' },
							{
								title: t('action'),
								key: 'action',
								width: 160,
								render: (_, course) => {
									if (mine?.some((item) => item.courseId === course.courseId)) {
										return (
											<Tag color='success' icon={<CheckCircleOutlined />}>
												{t('already')}
											</Tag>
										);
									}
									const over = taken !== undefined && limit !== undefined && taken + course.credits > limit;
									if (over) return <span className='text-muted'>{t('over')}</span>;
									return (
										<Popconfirm
											title={t('confirm', { course: course.title })}
											description={t('confirmText')}
											okText={t('ok')}
											cancelText={t('cancel')}
											onConfirm={() => enroll(course)}
										>
											<Button
												type='primary'
												aria-label={`${t('enroll')} ${course.courseId}`}
												loading={submitting === course.courseId}
												disabled={!mine || (submitting !== undefined && submitting !== course.courseId)}
											>
												{t('enroll')}
											</Button>
										</Popconfirm>
									);
								},
							},
						]}
					/>
				</PageCard>
			)}
			<Alert style={{ marginTop: 12 }} type='info' showIcon message={t('fiction')} />
		</PortalPage>
	);
};

export default RegisterPage;
