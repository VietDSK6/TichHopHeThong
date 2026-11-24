import ExpandText from '@/components/ExpandText';
import PageCard from '@/components/PageCard';
import PageHeader from '@/components/PageHeader';
import StatusTag from '@/components/StatusTag';
import TableBase from '@/components/Table';
import { usePolling } from '@/hooks/usePolling';
import { getRuns } from '@/services/Run';
import { formatDateTime } from '@/utils/format';
import { history, useIntl, useModel } from '@umijs/max';
import { Button, Col, Empty, Row } from 'antd';
import LabCard from './components/LabCard';

const DashboardPage = () => {
	const intl = useIntl();
	const { select } = useModel('run');
	const { data } = usePolling(() => getRuns(), 5_000);
	const t = (id: string) => intl.formatMessage({ id: `dashboard.${id}` });
	const runs = (data ?? []).filter((run) => run.startedAt !== null).slice(0, 10);

	return (
		<>
			<PageHeader id='dashboard' />
			<Row gutter={[12, 12]}>
				<Col span={24} lg={12}>
					<LabCard lab='mq' />
				</Col>
				<Col span={24} lg={12}>
					<LabCard lab='pubsub' />
				</Col>
				<Col span={24}>
					<PageCard title={t('recentRuns')}>
						{data && runs.length === 0 ? (
							<Empty description={t('noRuns')}>
								<Button type='primary' onClick={() => history.push('/mq')}>
									{t('createRun')}
								</Button>
							</Empty>
						) : (
							<TableBase<Run.IRecord>
								name={t('recentRuns')}
								rowKey='runId'
								loading={!data}
								dataSource={runs}
								columns={[
									{
										title: t('run'),
										dataIndex: 'runId',
										width: 115,
										render: (id: string) => <ExpandText value={id} />,
									},
									{
										title: t('lab'),
										dataIndex: 'lab',
										width: 150,
										render: (lab: Base.TLab) => intl.formatMessage({ id: `lab.${lab}.title` }),
									},
									{
										title: t('state'),
										dataIndex: 'state',
										width: 130,
										render: (state: Run.TState) => <StatusTag kind='run' value={state} />,
									},
									{
										title: t('events'),
										key: 'events',
										width: 75,
										align: 'right',
										render: (_, run) => run.config.count,
									},
									{
										title: t('delay'),
										key: 'delay',
										width: 80,
										align: 'right',
										render: (_, run) => `${run.config.delayMs} ms`,
									},
									{
										title: t('destinations'),
										key: 'destinations',
										width: 190,
										render: (_, run) => run.destinations.join(', '),
									},
									{ title: t('startedAt'), dataIndex: 'startedAt', width: 200, render: formatDateTime },
									{
										title: t('action'),
										key: 'action',
										width: 60,
										render: (_, run) => (
											<Button
												type='link'
												size='small'
												aria-label={`${t('view')} ${run.runId}`}
												onClick={() => {
													select(run.lab, run.runId);
													history.push(run.lab === 'mq' ? '/mq' : '/pubsub');
												}}
											>
												{t('view')}
											</Button>
										),
									},
								]}
							/>
						)}
					</PageCard>
				</Col>
			</Row>
		</>
	);
};

export default DashboardPage;
