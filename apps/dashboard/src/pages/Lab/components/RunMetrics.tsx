import StatisticsCard from '@/components/StatisticsCard';
import StatusTag from '@/components/StatusTag';
import { formatCount, formatMs, formatTime } from '@/utils/format';
import { useIntl } from '@umijs/max';
import { Alert, Space } from 'antd';
import React from 'react';

interface IProps {
	summary: Run.ISummary;
	topology: Lab.ITopology | undefined;
	stale: boolean;
}

const sum = (values: (number | null)[]): number | null =>
	values.length === 0 || values.some((value) => value === null)
		? null
		: values.reduce<number>((total, value) => total + (value ?? 0), 0);

const RunMetrics: React.FC<IProps> = ({ summary, topology, stale }) => {
	const intl = useIntl();
	const t = (id: string, values?: Record<string, string | number>) =>
		intl.formatMessage({ id: `metrics.${id}` }, values);
	const queues = topology?.queueMetrics ?? summary.queueMetrics;
	const bound = new Set(topology?.boundQueues ?? queues.map((queue) => queue.queue));
	const inLab = queues.filter((queue) => bound.has(queue.queue));
	const metricsStale = stale || (topology?.stale ?? summary.metricsStale);
	const observedAt = topology?.observedAt ?? summary.metricsObservedAt;
	const publishProblems = summary.failedPublishes + summary.unknownPublishes;
	const { observedFromLogs: logs, timings } = summary;
	const runStateText = intl.formatMessage({ id: `state.run.${summary.state}` });

	return (
		<Space direction='vertical' style={{ width: '100%' }} size='small'>
			<Space wrap>
				<StatusTag kind='run' value={summary.state} />
				<span className='mono'>{summary.runId}</span>
				<span className='text-muted'>
					{t('config', { count: summary.requestedEvents, delay: summary.config.delayMs })}
				</span>
				{timings?.startToLastCommitMs != null && (
					<span className='text-muted'>
						{t('duration')}: {formatMs(timings.startToLastCommitMs)}
					</span>
				)}
			</Space>
			{/* Spoken only when the run state changes, not on every counter update. */}
			<div className='visually-hidden' aria-live='polite'>
				{t('announce', { state: runStateText })}
			</div>

			{stale && <Alert type='warning' showIcon message={t('stale')} />}
			{summary.telemetryIncomplete && <Alert type='warning' showIcon message={t('incomplete')} />}
			{summary.config.residualAtStart && <Alert type='info' showIcon message={t('residual')} />}
			{summary.state === 'waiting' && <Alert type='info' showIcon message={t('waiting')} />}

			<StatisticsCard
				data={[
					{
						title: t('confirmed'),
						value: `${formatCount(summary.confirmedEvents)}/${formatCount(summary.requestedEvents)}`,
						note: publishProblems
							? t('publishProblems', { failed: summary.failedPublishes, unknown: summary.unknownPublishes })
							: t('confirmedNote'),
						tone: publishProblems ? 'error' : 'success',
					},
					{
						title: t('outcomes'),
						value: `${formatCount(summary.successfulOutcomes)}/${formatCount(summary.expectedOutcomes)}`,
						note: t('outcomesNote'),
						tone: summary.successfulOutcomes >= summary.expectedOutcomes ? 'success' : 'warning',
					},
					{
						title: t('ready'),
						value: formatCount(metricsStale ? null : sum(inLab.map((queue) => queue.ready))),
						note: metricsStale ? t('metricsStale') : t('labWide', { at: formatTime(observedAt) }),
						tone: metricsStale ? 'warning' : 'default',
					},
					{
						title: t('unacked'),
						value: formatCount(metricsStale ? null : sum(inLab.map((queue) => queue.unacked))),
						note: metricsStale ? t('metricsStale') : t('labWide', { at: formatTime(observedAt) }),
						tone: metricsStale ? 'warning' : 'default',
					},
					{
						title: t('attempts'),
						value: formatCount(logs.deliveryAttempts),
						note: t('fromLogs', { acks: logs.acksSent }),
					},
					{
						title: t('duplicates'),
						value: formatCount(logs.duplicatesSkipped),
						note: t('duplicatesNote', { rejected: logs.rejectedAttempts }),
					},
				]}
			/>
		</Space>
	);
};

export default RunMetrics;
