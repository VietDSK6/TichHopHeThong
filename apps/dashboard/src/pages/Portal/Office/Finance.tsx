import PageCard from '@/components/PageCard';
import StatisticsCard from '@/components/StatisticsCard';
import TableBase from '@/components/Table';
import { usePolling } from '@/hooks/usePolling';
import { getFees, getStudents } from '@/services/Portal';
import { formatCount } from '@/utils/format';
import { formatMoment, formatVnd } from '@/utils/portal';
import { useIntl } from '@umijs/max';
import { Form, Select, Space, Tag } from 'antd';
import { useEffect, useId, useState } from 'react';
import PortalPage from '../components/PortalPage';
import Unavailable from '../components/Unavailable';

const FinancePage = () => {
	const intl = useIntl();
	const fieldId = useId();
	const [students, setStudents] = useState<Academic.IStudent[]>([]);
	const [studentId, setStudentId] = useState<string>();
	const [page, setPage] = useState(1);
	const [limit, setLimit] = useState(10);
	const { data, failed, reload } = usePolling(() => getFees({ studentId, limit, offset: (page - 1) * limit }), 5_000);
	const t = (id: string) => intl.formatMessage({ id: `portal.finance.${id}` });

	useEffect(() => {
		getStudents().then(setStudents, () => undefined);
	}, []);

	return (
		<PortalPage id='portal.finance'>
			<Space direction='vertical' size='middle' style={{ width: '100%' }}>
				{failed && <Unavailable source='Finance' />}
				{data && !data.academicAvailable && <Unavailable source='Academic' />}
				<StatisticsCard
					data={[
						{ title: t('total'), value: formatVnd(data?.totalVnd), note: t('unpaid') },
						{ title: t('count'), value: formatCount(data?.total) },
						{ title: t('students'), value: formatCount(data?.students) },
					]}
				/>
				<PageCard title={t('list')}>
					<Form layout='vertical'>
						<Form.Item label={t('filter')} htmlFor={`${fieldId}-student`}>
							<Select
								id={`${fieldId}-student`}
								allowClear
								showSearch
								optionFilterProp='label'
								value={studentId}
								onChange={(value?: string) => {
									setStudentId(value);
									setPage(1);
									reload();
								}}
								options={students.map((s) => ({ value: s.studentId, label: `${s.studentId} · ${s.displayName}` }))}
							/>
						</Form.Item>
					</Form>
					<TableBase<Portal.IFee>
						name={t('table')}
						rowKey='feeId'
						loading={!data && !failed}
						dataSource={data?.items ?? []}
						columns={[
							{
								title: t('student'),
								key: 'student',
								width: 220,
								render: (_, fee) => `${fee.studentId}${fee.studentName ? ` · ${fee.studentName}` : ''}`,
							},
							{
								title: t('course'),
								key: 'course',
								width: 270,
								render: (_, fee) => (fee.courseId ? `${fee.courseId} · ${fee.courseTitle}` : '–'),
							},
							{
								title: t('amount'),
								dataIndex: 'amountVnd',
								width: 130,
								align: 'right',
								render: (value: number) => formatVnd(value),
							},
							{ title: t('status'), key: 'status', width: 130, render: () => <Tag color='warning'>{t('unpaid')}</Tag> },
							{ title: t('createdAt'), dataIndex: 'createdAt', width: 150, render: formatMoment },
						]}
						pagination={{
							current: page,
							pageSize: limit,
							total: data?.total ?? 0,
							showSizeChanger: true,
							pageSizeOptions: [10, 20, 50],
							onChange: (nextPage, nextLimit) => {
								setPage(nextPage);
								setLimit(nextLimit);
								reload();
							},
						}}
					/>
				</PageCard>
			</Space>
		</PortalPage>
	);
};

export default FinancePage;
