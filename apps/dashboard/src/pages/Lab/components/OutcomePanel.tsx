import { ColumnChart } from '@/components/Chart';
import TableBase from '@/components/Table';
import { formatCount } from '@/utils/format';
import { useIntl } from '@umijs/max';
import { Empty, Progress, Space } from 'antd';
import React from 'react';

/** MQ: how the workers shared the work. Pub/Sub: each subscriber against its own expectation. */
const OutcomePanel: React.FC<{ summary: Run.ISummary }> = ({ summary }) => {
	const intl = useIntl();
	const t = (id: string) => intl.formatMessage({ id: `outcomes.${id}` });

	if (summary.lab === 'pubsub') {
		return (
			<Space direction='vertical' style={{ width: '100%' }} size='middle'>
				{summary.expectedDestinations.map((destination) => {
					const done = summary.successfulByDestination[destination] ?? 0;
					const expected = summary.expectedByDestination[destination] ?? 0;
					return (
						<div key={destination}>
							<b>{destination}</b>{' '}
							<span>
								{formatCount(done)}/{formatCount(expected)}
							</span>
							<Progress
								percent={expected ? Math.floor((done / expected) * 100) : 0}
								showInfo={false}
								aria-label={`${destination}: ${done}/${expected}`}
							/>
						</div>
					);
				})}
			</Space>
		);
	}

	const workers = Object.entries(summary.workerOutcomes);
	if (workers.length === 0) return <Empty description={t('empty')} />;
	return (
		<>
			<ColumnChart
				caption={t('workers')}
				seriesName={t('count')}
				categories={workers.map(([worker]) => worker)}
				values={workers.map(([, count]) => count)}
			/>
			<TableBase
				name={t('workers')}
				rowKey='worker'
				dataSource={workers.map(([worker, count]) => ({ worker, count }))}
				columns={[
					{ title: t('worker'), dataIndex: 'worker', width: 160 },
					{ title: t('count'), dataIndex: 'count', width: 100, align: 'right' },
				]}
			/>
		</>
	);
};

export default OutcomePanel;
