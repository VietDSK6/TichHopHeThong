import { serviceState, type TServiceState } from '@/services/Lab/constant';
import { formatCount } from '@/utils/format';
import { useIntl } from '@umijs/max';
import { Empty } from 'antd';
import React from 'react';
import './topology.less';

interface IProps {
	topology: Lab.ITopology | undefined;
	services: Lab.IService[] | undefined;
}

const ROW = 92;
const BOX = { width: 150, height: 64 };
const COLUMNS = [2, 180, 358, 548];
const WIDTH = 702;

const MARK: Partial<Record<TServiceState, string>> = { consuming: '✓', paused: '❚❚', not_started: '○' };

const Box: React.FC<{ x: number; y: number; kind: string; lines: string[] }> = ({ x, y, kind, lines }) => (
	<g className={`node ${kind}`} transform={`translate(${x} ${y - BOX.height / 2})`}>
		<rect width={BOX.width} height={BOX.height} rx={4} />
		{lines.map((line, index) => (
			<text key={index} x={10} y={20 + index * 18} className={index === 0 ? 'name' : 'info'}>
				{line}
			</text>
		))}
	</g>
);

const Arrow: React.FC<{ from: [number, number]; to: [number, number]; dashed?: boolean }> = ({ from, to, dashed }) => {
	const middle = (from[0] + to[0]) / 2;
	return (
		<path
			className={dashed ? 'arrow off' : 'arrow'}
			d={`M${from[0]} ${from[1]} C${middle} ${from[1]} ${middle} ${to[1]} ${to[0] - 2} ${to[1]}`}
			markerEnd='url(#arrow-head)'
		/>
	);
};

/**
 * Structure from live bindings, numbers from live queue totals, consumer state from the services.
 * Arrows are conceptual: nothing here claims to show an individual message moving.
 */
const TopologyGraph: React.FC<IProps> = ({ topology, services }) => {
	const intl = useIntl();
	const t = (id: string) => intl.formatMessage({ id: `topology.${id}` });
	if (!topology || topology.boundQueues.length === 0) return <Empty description={t('empty')} />;

	const queues = topology.boundQueues.map((queue) => ({
		queue,
		metric: topology.queueMetrics.find((item) => item.queue === queue),
		consumers: (services ?? []).filter(
			(service) =>
				service.status?.queue === queue ||
				(!service.status &&
					(topology.lab === 'mq' ? queue === 'finance.tasks' : queue === `${service.destination}.events`)),
		),
	}));
	// One row per consumer, at least one per queue.
	let row = 0;
	const placed = queues.map((item) => {
		const start = row;
		row += Math.max(1, item.consumers.length);
		return { ...item, start, y: ((start + row) / 2) * ROW };
	});
	const height = row * ROW;
	const center = height / 2;
	const right = (column: number) => (COLUMNS[column] ?? 0) + BOX.width;
	const left = (column: number) => COLUMNS[column] ?? 0;

	const description = placed
		.map(
			({ queue, metric, consumers }) =>
				`${queue}: ${t('ready')} ${formatCount(metric?.ready)}, ${t('unacked')} ${formatCount(metric?.unacked)}; ` +
				consumers.map((c) => `${c.id} ${intl.formatMessage({ id: `state.service.${serviceState(c)}` })}`).join(', '),
		)
		.join('. ');

	return (
		<figure>
			<div className='topology' tabIndex={0} role='region' aria-label={t('region')}>
				<svg
					role='img'
					aria-label={`${t('label')} ${topology.exchange} (${topology.exchangeType}). ${description}`}
					viewBox={`0 0 ${WIDTH} ${height}`}
					style={{ minWidth: 600, maxHeight: 460 }}
				>
					<defs>
						<marker id='arrow-head' viewBox='0 0 8 8' refX='7' refY='4' markerWidth='7' markerHeight='7' orient='auto'>
							<path d='M0 0 L8 4 L0 8 z' />
						</marker>
					</defs>
					<Arrow from={[right(0), center]} to={[left(1), center]} />
					{placed.map(({ queue, y, start, consumers }) => (
						<React.Fragment key={queue}>
							<Arrow from={[right(1), center]} to={[left(2), y]} />
							{consumers.map((consumer, index) => (
								<Arrow
									key={consumer.id}
									from={[right(2), y]}
									to={[left(3), (start + index + 0.5) * ROW]}
									dashed={serviceState(consumer) !== 'consuming'}
								/>
							))}
						</React.Fragment>
					))}
					<Box x={left(0)} y={center} kind='producer' lines={['Academic', t('producer')]} />
					<Box
						x={left(1)}
						y={center}
						kind='exchange'
						lines={[topology.exchange, `${topology.exchangeType} exchange`]}
					/>
					{placed.map(({ queue, y, metric, consumers, start }) => (
						<React.Fragment key={queue}>
							<Box
								x={left(2)}
								y={y}
								kind={(metric?.ready ?? 0) > 0 ? 'queue backlog' : 'queue'}
								lines={[
									queue,
									`${t('ready')} ${formatCount(metric?.ready)}`,
									`${t('unacked')} ${formatCount(metric?.unacked)}`,
								]}
							/>
							{consumers.map((consumer, index) => {
								const state = serviceState(consumer);
								return (
									<Box
										key={consumer.id}
										x={left(3)}
										y={(start + index + 0.5) * ROW}
										kind={`consumer ${state}`}
										lines={[
											consumer.id,
											`${MARK[state] ?? '!'} ${intl.formatMessage({ id: `state.service.${state}` })}`,
										]}
									/>
								);
							})}
						</React.Fragment>
					))}
				</svg>
			</div>
			<figcaption className='text-muted'>{t('caption')}</figcaption>
		</figure>
	);
};

export default TopologyGraph;
