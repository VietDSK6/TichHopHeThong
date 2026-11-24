import { ColumnChart } from '@/components/Chart';
import PageCard from '@/components/PageCard';
import PageHeader from '@/components/PageHeader';
import StatusTag from '@/components/StatusTag';
import TableBase from '@/components/Table';
import { usePolling } from '@/hooks/usePolling';
import { exportUrl, getRun, getRuns } from '@/services/Run';
import { configDifferences, configOf, speedComparable, timingProblems } from '@/utils/compare';
import { download } from '@/utils/download';
import { formatCount, formatMs } from '@/utils/format';
import { DownloadOutlined } from '@ant-design/icons';
import { useIntl, useSearchParams } from '@umijs/max';
import { Alert, Button, Col, Empty, Flex, Form, Row, Select, Space } from 'antd';
import React, { useId } from 'react';

interface MetricRow {
	key: string;
	metric: string;
	a: React.ReactNode;
	b: React.ReactNode;
	difference: string;
}

const signed = (value: number, text: string): string => (value > 0 ? `+${text}` : value < 0 ? `−${text}` : text);

/** Two recorded runs side by side. Only measured values; no speedup is derived from worker counts. */
const ComparisonPage = () => {
	const intl = useIntl();
	const fieldId = useId();
	const [params, setParams] = useSearchParams();
	const ids = { a: params.get('a') ?? undefined, b: params.get('b') ?? undefined };
	const runs = usePolling(() => getRuns(), 5_000);
	const first = usePolling(() => getRun(ids.a ?? ''), 3_000, !!ids.a);
	const second = usePolling(() => getRun(ids.b ?? ''), 3_000, !!ids.b);
	const a = first.data?.runId === ids.a ? first.data : undefined;
	const b = second.data?.runId === ids.b ? second.data : undefined;
	const t = (id: string, values?: Record<string, string>) => intl.formatMessage({ id: `compare.${id}` }, values);

	const choose = (key: 'a' | 'b', value: string) => {
		const next = new URLSearchParams(params);
		next.set(key, value);
		setParams(next);
	};

	const options = (runs.data ?? [])
		.filter((run) => run.startedAt !== null)
		.map((run) => ({
			value: run.runId,
			label: `${run.runId.slice(0, 8)} · ${intl.formatMessage({ id: `lab.${run.lab}.title` })} · ${run.config.count} · ${
				run.config.delayMs
			} ms · ${intl.formatMessage({ id: `state.run.${run.state}` })} · ${new Date(run.createdAt).toLocaleTimeString('en-GB')}`,
		}));

	const picker = (
		<PageCard title={t('select')}>
			<Form layout='vertical'>
				<Row gutter={12}>
					{(['a', 'b'] as const).map((key) => (
						<Col span={24} lg={12} key={key}>
							<Form.Item label={t(`run.${key}`)} htmlFor={`${fieldId}-${key}`}>
								<Select
									id={`${fieldId}-${key}`}
									showSearch
									optionFilterProp='label'
									value={ids[key]}
									placeholder={t('choose')}
									onChange={(value: string) => choose(key, value)}
									options={options}
								/>
							</Form.Item>
						</Col>
					))}
				</Row>
			</Form>
			{(['a', 'b'] as const).map((key) => {
				const runId = ids[key];
				return (
					runId && (
						<Flex key={key} gap={8} wrap align='center' style={{ marginBottom: 4 }}>
							<b>{t(`run.${key}`)}</b> <span className='mono'>{runId}</span>
							{(['json', 'csv'] as const).map((format) => (
								<Button
									key={format}
									size='small'
									icon={<DownloadOutlined />}
									onClick={() => void download(exportUrl(runId, format))}
									aria-label={`${format.toUpperCase()} ${t(`run.${key}`)}`}
								>
									{format.toUpperCase()}
								</Button>
							))}
						</Flex>
					)
				);
			})}
		</PageCard>
	);

	if (!a || !b) {
		return (
			<>
				<PageHeader id='compare' />
				<Space direction='vertical' style={{ width: '100%' }} size='middle'>
					{picker}
					<Empty description={t('empty')} />
				</Space>
			</>
		);
	}

	const configs = { a: configOf(a), b: configOf(b) };
	const differences = configDifferences(configs.a, configs.b);
	const problems = [
		...timingProblems(a).map((problem) => t(`problem.${problem}`, { run: t('run.a') })),
		...timingProblems(b).map((problem) => t(`problem.${problem}`, { run: t('run.b') })),
	];
	const comparable = speedComparable(a, b);
	const list = (values: string[] | number[] | null) => (values ? values.join(', ') || '–' : t('notRecorded'));

	const text = (key: string, left: React.ReactNode, right: React.ReactNode): MetricRow => ({
		key,
		metric: t(`metric.${key}`),
		a: left,
		b: right,
		difference: '',
	});
	const count = (key: string, pick: (run: Run.ISummary) => number): MetricRow => ({
		...text(key, formatCount(pick(a)), formatCount(pick(b))),
		difference: signed(pick(b) - pick(a), formatCount(Math.abs(pick(b) - pick(a)))),
	});
	const timing = (
		key: 'startToLastCommitMs' | 'firstConfirmToLastCommitMs' | 'throughputPerSecond' | 'latencyP50Ms' | 'latencyP95Ms',
	): MetricRow => {
		const format = (value: number | null | undefined) =>
			key === 'throughputPerSecond' ? (value == null ? '–' : value.toFixed(2)) : formatMs(value);
		const [left, right] = [a.timings?.[key], b.timings?.[key]];
		return {
			...text(key, format(left), format(right)),
			// A difference of speeds is only shown when the two runs may be compared.
			difference:
				comparable && left != null && right != null
					? signed(right - left, format(Math.abs(right - left)))
					: t('notComparable'),
		};
	};

	const settings: MetricRow[] = [
		text('state', <StatusTag kind='run' value={a.state} />, <StatusTag kind='run' value={b.state} />),
		text('lab', intl.formatMessage({ id: `lab.${a.lab}.title` }), intl.formatMessage({ id: `lab.${b.lab}.title` })),
		text('count', formatCount(configs.a.count), formatCount(configs.b.count)),
		text('delayMs', `${configs.a.delayMs} ms`, `${configs.b.delayMs} ms`),
		text('destinations', list(configs.a.destinations), list(configs.b.destinations)),
		text('consumers', list(configs.a.consumers), list(configs.b.consumers)),
		text('prefetch', list(configs.a.prefetch), list(configs.b.prefetch)),
	];
	const results: MetricRow[] = [
		count('confirmed', (run) => run.confirmedEvents),
		count('publishProblems', (run) => run.failedPublishes + run.unknownPublishes),
		count('expectedOutcomes', (run) => run.expectedOutcomes),
		count('successfulOutcomes', (run) => run.successfulOutcomes),
		count('attempts', (run) => run.observedFromLogs.deliveryAttempts),
		count('duplicates', (run) => run.observedFromLogs.duplicatesSkipped),
		count('rejected', (run) => run.observedFromLogs.rejectedAttempts),
		timing('startToLastCommitMs'),
		timing('firstConfirmToLastCommitMs'),
		timing('throughputPerSecond'),
		timing('latencyP50Ms'),
		timing('latencyP95Ms'),
	];

	const table = (name: string, rows: MetricRow[], withDifference: boolean) => (
		<TableBase<MetricRow>
			name={name}
			rowKey='key'
			dataSource={rows}
			rowClassName={(row) => (differences.some((key) => key === row.key) ? 'row-differs' : '')}
			columns={[
				{ title: t('metricName'), dataIndex: 'metric', width: 230, rowScope: 'row' },
				{ title: t('run.a'), dataIndex: 'a', width: 190 },
				{ title: t('run.b'), dataIndex: 'b', width: 190 },
				...(withDifference ? [{ title: t('difference'), dataIndex: 'difference', width: 150 }] : []),
			]}
		/>
	);

	const chart = (key: 'startToLastCommitMs' | 'throughputPerSecond', caption: string, scale: number) => {
		const values = [a.timings?.[key], b.timings?.[key]];
		if (values.some((value) => value == null)) return null;
		return (
			<ColumnChart
				caption={caption}
				seriesName={caption}
				categories={[`${t('run.a')} · ${a.runId.slice(0, 8)}`, `${t('run.b')} · ${b.runId.slice(0, 8)}`]}
				values={values.map((value) => Math.round(((value ?? 0) / scale) * 100) / 100)}
			/>
		);
	};

	return (
		<>
			<PageHeader id='compare' />
			<Space direction='vertical' style={{ width: '100%' }} size='middle'>
				{picker}
				{differences.length > 0 && (
					<Alert
						type='warning'
						showIcon
						message={t('differs')}
						description={differences.map((key) => t(`metric.${key}`)).join(', ')}
					/>
				)}
				{a.lab !== b.lab && <Alert type='warning' showIcon message={t('labs')} />}
				{problems.length > 0 && (
					<Alert type='warning' showIcon message={t('excluded')} description={problems.join(' ')} />
				)}
				<Row gutter={[12, 12]}>
					<Col span={24} xxl={10}>
						<PageCard title={t('settings')}>{table(t('settings'), settings, false)}</PageCard>
					</Col>
					<Col span={24} xxl={14}>
						<PageCard title={t('results')}>{table(t('results'), results, true)}</PageCard>
					</Col>
					{comparable && (
						<>
							<Col span={24} lg={12}>
								<PageCard title={t('chartWall')}>{chart('startToLastCommitMs', t('chartWallCaption'), 1000)}</PageCard>
							</Col>
							<Col span={24} lg={12}>
								<PageCard title={t('chartThroughput')}>
									{chart('throughputPerSecond', t('chartThroughputCaption'), 1)}
								</PageCard>
							</Col>
						</>
					)}
					<Col span={24}>
						<PageCard title={t('definitions')}>
							<ul style={{ margin: 0, paddingLeft: 18 }}>
								{['wall', 'throughput', 'latency', 'logs', 'limits'].map((id) => (
									<li key={id}>{t(`definition.${id}`)}</li>
								))}
							</ul>
						</PageCard>
					</Col>
				</Row>
			</Space>
		</>
	);
};

export default ComparisonPage;
