import PageCard from '@/components/PageCard';
import StatusTag from '@/components/StatusTag';
import TableBase from '@/components/Table';
import { useLab } from '@/hooks/useLab';
import { serviceState } from '@/services/Lab/constant';
import { formatCount } from '@/utils/format';
import { history, useIntl } from '@umijs/max';
import { Button, Space } from 'antd';
import React from 'react';

const LabCard: React.FC<{ lab: Base.TLab }> = ({ lab }) => {
	const intl = useIntl();
	const { topology, services } = useLab(lab);
	const t = (id: string) => intl.formatMessage({ id: `dashboard.${id}` });
	const title = intl.formatMessage({ id: `lab.${lab}.title` });
	const unknown = !topology || topology.stale;

	return (
		<PageCard
			title={title}
			extra={
				<Button type='link' onClick={() => history.push(lab === 'mq' ? '/mq' : '/pubsub')}>
					{t('open')} {title}
				</Button>
			}
		>
			<p>{intl.formatMessage({ id: `dashboard.${lab}.explain` })}</p>
			<Space wrap style={{ marginBottom: 12 }}>
				{(services ?? []).map((service) => (
					<span key={service.id}>
						{service.id} <StatusTag kind='service' value={serviceState(service)} />
					</span>
				))}
			</Space>
			<TableBase
				name={`${title}: ${t('queues')}`}
				rowKey='queue'
				dataSource={topology?.queueMetrics ?? []}
				columns={[
					{ title: t('queue'), dataIndex: 'queue', width: 160 },
					...(['ready', 'unacked', 'consumers'] as const).map((key) => ({
						title: t(key),
						dataIndex: key,
						width: 90,
						align: 'right' as const,
						render: (value: number | null) => formatCount(unknown ? null : value),
					})),
				]}
			/>
			{unknown && <p className='text-muted'>{t('metricsUnknown')}</p>}
		</PageCard>
	);
};

export default LabCard;
