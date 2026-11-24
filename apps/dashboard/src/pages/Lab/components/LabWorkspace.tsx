import PageCard from '@/components/PageCard';
import PageHeader from '@/components/PageHeader';
import { useLab } from '@/hooks/useLab';
import { useRunStream } from '@/hooks/useRunStream';
import { useIntl, useModel } from '@umijs/max';
import { Col, Empty, Row } from 'antd';
import React, { useState } from 'react';
import EventInspector from './EventInspector';
import EventTable from './EventTable';
import LogTable from './LogTable';
import OutcomePanel from './OutcomePanel';
import RunMetrics from './RunMetrics';
import RunToolbar from './RunToolbar';
import TopologyGraph from './TopologyGraph';

const LabWorkspace: React.FC<{ lab: Base.TLab }> = ({ lab }) => {
	const intl = useIntl();
	const { selected } = useModel('run');
	const runId = selected[lab];
	const stream = useRunStream(runId);
	const { summary, logs, stale } = stream;
	const live = useLab(lab);
	const [eventId, setEventId] = useState<string>();
	const t = (id: string) => intl.formatMessage({ id: `lab.${id}` });

	return (
		<>
			<PageHeader id={`lab.${lab}`} />
			<Row gutter={[12, 12]}>
				<Col span={24}>
					<PageCard title={t('run')}>
						<RunToolbar lab={lab} summary={summary} />
						{summary ? (
							<RunMetrics summary={summary} topology={live.topology} stale={stale} />
						) : (
							<Empty description={t('noRun')} />
						)}
					</PageCard>
				</Col>
				<Col span={24} xl={16}>
					<PageCard title={t('topology')}>
						<TopologyGraph topology={live.topology} services={live.services} />
					</PageCard>
				</Col>
				<Col span={24} xl={8}>
					<PageCard title={t(lab === 'mq' ? 'workers' : 'subscribers')}>
						{summary ? <OutcomePanel summary={summary} /> : <Empty description={t('noRun')} />}
					</PageCard>
				</Col>
				{runId && summary && (
					<>
						<Col span={24} xxl={12}>
							<PageCard title={t('events')}>
								<EventTable
									runId={runId}
									destinations={summary.expectedDestinations.length}
									version={`${summary.state}/${summary.confirmedEvents}/${summary.successfulOutcomes}`}
									onSelect={setEventId}
								/>
							</PageCard>
						</Col>
						<Col span={24} xxl={12}>
							<PageCard title={t('logs')}>
								<LogTable logs={logs} />
							</PageCard>
						</Col>
						<EventInspector runId={runId} eventId={eventId} onClose={() => setEventId(undefined)} />
					</>
				)}
			</Row>
		</>
	);
};

export default LabWorkspace;
