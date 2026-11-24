import { ColumnChart } from '@/components/Chart';
import PageCard from '@/components/PageCard';
import StatisticsCard from '@/components/StatisticsCard';
import TableBase from '@/components/Table';
import { usePolling } from '@/hooks/usePolling';
import { getRecentEnrollments, getTraining } from '@/services/Portal';
import { formatCount } from '@/utils/format';
import { CheckCircleOutlined, ClockCircleOutlined } from '@ant-design/icons';
import { formatMoment } from '@/utils/portal';
import { useIntl } from '@umijs/max';
import { Alert, Col, Empty, Form, Row, Segmented, Space, Tag } from 'antd';
import { useState } from 'react';
import PortalPage from '../components/PortalPage';
import Unavailable from '../components/Unavailable';

interface CourseRow {
	courseId: string;
	title: string;
	academic: number | null;
	analytics: number | null;
}

const TrainingPage = () => {
	const intl = useIntl();
	const [queuedOnly, setQueuedOnly] = useState(false);
	const [page, setPage] = useState(1);
	const training = usePolling(getTraining, 4_000);
	const recent = usePolling(() => getRecentEnrollments({ limit: 10, offset: (page - 1) * 10, queuedOnly }), 4_000);
	const t = (id: string, values?: Record<string, string>) =>
		intl.formatMessage({ id: `portal.training.${id}` }, values);

	const stats = training.data?.stats.available ? training.data.stats.data : undefined;
	const courses = training.data?.courses.available ? training.data.courses.data : undefined;
	const registrations = new Map(stats?.courses.map((course) => [course.courseId, course.registrations]));
	const ids = [...new Set([...(courses ?? []).map((c) => c.courseId), ...registrations.keys()])].sort();
	const rows: CourseRow[] = ids.map((courseId) => {
		const course = courses?.find((candidate) => candidate.courseId === courseId);
		return {
			courseId,
			title: course?.title ?? '–',
			academic: course?.enrolled ?? null,
			analytics: stats ? (registrations.get(courseId) ?? 0) : null,
		};
	});
	const charted = rows
		.filter((row) => (row.analytics ?? 0) > 0)
		.sort((a, b) => (b.analytics ?? 0) - (a.analytics ?? 0));
	const queued = recent.data?.queued;

	return (
		<PortalPage id='portal.training'>
			<Space direction='vertical' size='middle' style={{ width: '100%' }}>
				{training.data && !training.data.stats.available && <Unavailable source='Analytics' />}
				{((training.data && !training.data.courses.available) || recent.failed) && <Unavailable source='Academic' />}
				{!!queued && <Alert type='warning' showIcon message={t('queued', { count: String(queued) })} />}
				<StatisticsCard
					data={[
						{
							title: t('enrolled'),
							value: formatCount(
								recent.data && !queuedOnly ? recent.data.total : courses?.reduce((n, c) => n + c.enrolled, 0),
							),
							note: 'Academic',
						},
						{ title: t('counted'), value: formatCount(stats?.total), note: 'Analytics' },
						{
							title: t('waiting'),
							value: formatCount(queued),
							note: t('waitingNote'),
							tone: queued ? 'warning' : 'default',
						},
					]}
				/>
				<Row gutter={[12, 12]}>
					<Col span={24} lg={12}>
						<PageCard title={t('chart')}>
							{charted.length > 0 ? (
								<ColumnChart
									caption={t('chartCaption')}
									seriesName={t('registrations')}
									categories={charted.map((row) => row.courseId)}
									values={charted.map((row) => row.analytics ?? 0)}
								/>
							) : (
								<Empty description={stats ? t('none') : t('unknown')} />
							)}
						</PageCard>
					</Col>
					<Col span={24} lg={12}>
						<PageCard title={t('byCourse')}>
							<p className='text-muted'>{t('eventual')}</p>
							<TableBase<CourseRow>
								name={t('byCourse')}
								rowKey='courseId'
								dataSource={rows}
								columns={[
									{
										title: t('course'),
										key: 'course',
										width: 260,
										rowScope: 'row',
										render: (_, row) => `${row.courseId} · ${row.title}`,
									},
									{ title: 'Academic', dataIndex: 'academic', width: 90, align: 'right', render: formatCount },
									{ title: 'Analytics', dataIndex: 'analytics', width: 90, align: 'right', render: formatCount },
								]}
							/>
						</PageCard>
					</Col>
				</Row>
				<PageCard title={t('recent')}>
					<Form layout='vertical'>
						<Form.Item label={t('filter')}>
							<Segmented
								value={queuedOnly ? 'queued' : 'all'}
								onChange={(value) => {
									setQueuedOnly(value === 'queued');
									setPage(1);
									recent.reload();
								}}
								options={[
									{ value: 'all', label: t('all') },
									{ value: 'queued', label: t('onlyQueued') },
								]}
							/>
						</Form.Item>
					</Form>
					<TableBase<Portal.IEnrollment>
						name={t('recent')}
						rowKey='enrollmentId'
						loading={!recent.data && !recent.failed}
						dataSource={recent.data?.items ?? []}
						columns={[
							{
								title: t('student'),
								key: 'student',
								width: 230,
								render: (_, e) => `${e.studentId} · ${e.studentName}`,
							},
							{ title: t('course'), key: 'course', width: 270, render: (_, e) => `${e.courseId} · ${e.courseTitle}` },
							{ title: t('at'), dataIndex: 'enrolledAt', width: 150, render: formatMoment },
							{
								title: t('event'),
								key: 'event',
								width: 200,
								render: (_, e) =>
									e.delivery === 'confirmed' ? (
										<Tag color='success' icon={<CheckCircleOutlined />}>
											{t('sent')}
										</Tag>
									) : (
										<Space direction='vertical' size={0}>
											<Tag color='warning' icon={<ClockCircleOutlined />}>
												{t('notSent', { attempts: String(e.attempts) })}
											</Tag>
											<span className='text-muted'>{e.deliveryError}</span>
										</Space>
									),
							},
						]}
						pagination={{
							current: page,
							pageSize: 10,
							total: recent.data?.total ?? 0,
							showSizeChanger: false,
							onChange: (next) => {
								setPage(next);
								recent.reload();
							},
						}}
					/>
				</PageCard>
			</Space>
		</PortalPage>
	);
};

export default TrainingPage;
