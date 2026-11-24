import PageCard from '@/components/PageCard';
import StatusTag from '@/components/StatusTag';
import TableBase from '@/components/Table';
import { useLab } from '@/hooks/useLab';
import { controlService } from '@/services/Lab';
import { serviceState } from '@/services/Lab/constant';
import { formatCount } from '@/utils/format';
import { PauseCircleOutlined, PlayCircleOutlined } from '@ant-design/icons';
import { useIntl } from '@umijs/max';
import { App, Button, Space } from 'antd';
import React, { useState } from 'react';

const LabFaults: React.FC<{ lab: Base.TEventLab }> = ({ lab }) => {
	const intl = useIntl();
	const { message } = App.useApp();
	const { topology, services, reload } = useLab(lab);
	const [pending, setPending] = useState<string>();
	const t = (id: string, values?: Record<string, string>) => intl.formatMessage({ id: `faults.${id}` }, values);
	const title = intl.formatMessage({ id: `lab.${lab}.title` });
	const stale = !topology || topology.stale;

	const act = async (service: Lab.IService, action: Lab.TAction) => {
		setPending(service.id);
		try {
			const status = await controlService(lab, service.id, action);
			// Report the state the service answered with, not the one that was asked for.
			const state = intl.formatMessage({ id: `state.service.${status?.state ?? 'unreachable'}` });
			void message.info(`${service.id}: ${state}`);
			reload();
		} catch {
			// The HTTP layer already showed the API's reason.
		} finally {
			setPending(undefined);
		}
	};

	const queueOf = (service: Lab.IService) =>
		topology?.queueMetrics.find(
			(queue) =>
				queue.queue === service.status?.queue ||
				(!service.status && queue.queue === (lab === 'mq' ? 'finance.tasks' : `${service.destination}.events`)),
		);

	return (
		<PageCard title={title}>
			<TableBase<Lab.IService>
				name={`${title}: ${t('consumers')}`}
				rowKey='id'
				loading={!services}
				dataSource={services ?? []}
				columns={[
					{ title: t('consumer'), dataIndex: 'id', width: 150 },
					{
						title: t('state'),
						key: 'state',
						width: 150,
						render: (_, service) => (
							<Space direction='vertical' size={0}>
								<StatusTag kind='service' value={serviceState(service)} />
								{service.status?.lastError && <span className='text-muted'>{service.status.lastError}</span>}
							</Space>
						),
					},
					{
						title: t('backlog'),
						key: 'backlog',
						width: 170,
						render: (_, service) => {
							const queue = queueOf(service);
							if (!queue) return '–';
							return `${queue.queue}: ${formatCount(stale ? null : queue.ready)} / ${formatCount(
								stale ? null : queue.unacked,
							)}`;
						},
					},
					{
						title: t('action'),
						key: 'action',
						width: 140,
						render: (_, service) => {
							const state = serviceState(service);
							const resume = state === 'paused' || state === 'paused_error' || state === 'draining';
							const label = t(resume ? 'resume' : 'pause');
							return (
								<Button
									icon={resume ? <PlayCircleOutlined /> : <PauseCircleOutlined />}
									aria-label={`${label} ${service.id}`}
									disabled={!service.reachable || (!resume && state !== 'consuming')}
									loading={pending === service.id}
									onClick={() => void act(service, resume ? 'resume' : 'pause')}
								>
									{label}
								</Button>
							);
						},
					},
				]}
			/>
		</PageCard>
	);
};

export default LabFaults;
