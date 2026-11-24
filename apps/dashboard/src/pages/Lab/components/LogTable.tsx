import ExpandText from '@/components/ExpandText';
import TableBase from '@/components/Table';
import type { IColumn } from '@/components/Table/typing';
import { formatTime } from '@/utils/format';
import { useIntl } from '@umijs/max';
import { Flex, Form, Select } from 'antd';
import React, { useId, useMemo, useState } from 'react';

/** Most recent structured logs of the run, as the services wrote them. */
const LogTable: React.FC<{ logs: Run.ILog[] }> = ({ logs }) => {
	const intl = useIntl();
	const fieldId = useId();
	const [stage, setStage] = useState<string>();
	const [source, setSource] = useState<string>();
	const t = (id: string) => intl.formatMessage({ id: `logs.${id}` });
	const sourceOf = (log: Run.ILog) => log.workerId ?? log.service;

	const options = useMemo(() => {
		const list = (values: string[]) => [...new Set(values)].sort().map((value) => ({ value, label: value }));
		return { stages: list(logs.map((log) => log.stage)), sources: list(logs.map(sourceOf)) };
	}, [logs]);

	const rows = logs.filter((log) => (!stage || log.stage === stage) && (!source || sourceOf(log) === source));

	const columns: IColumn<Run.ILog>[] = [
		{ title: t('at'), dataIndex: 'at', width: 170, render: formatTime },
		{ title: t('source'), key: 'source', width: 140, render: (_, log) => sourceOf(log) },
		{ title: t('stage'), dataIndex: 'stage', width: 190, render: (value: string) => <b>{value}</b> },
		{
			title: t('event'),
			dataIndex: 'eventId',
			width: 120,
			render: (value: string | null) => (value ? <ExpandText value={value} /> : '–'),
		},
		{
			title: t('details'),
			dataIndex: 'details',
			width: 260,
			ellipsis: true,
			render: (value: Record<string, unknown>) => (
				<span className='mono'>{Object.keys(value).length ? JSON.stringify(value) : ''}</span>
			),
		},
	];

	return (
		<>
			<Form layout='vertical'>
				<Flex gap={8} wrap>
					<Form.Item label={t('stage')} htmlFor={`${fieldId}-stage`} style={{ flex: '0 1 220px', marginBottom: 8 }}>
						<Select id={`${fieldId}-stage`} allowClear value={stage} onChange={setStage} options={options.stages} />
					</Form.Item>
					<Form.Item label={t('source')} htmlFor={`${fieldId}-source`} style={{ flex: '0 1 220px', marginBottom: 8 }}>
						<Select id={`${fieldId}-source`} allowClear value={source} onChange={setSource} options={options.sources} />
					</Form.Item>
				</Flex>
			</Form>
			<TableBase<Run.ILog>
				name={t('table')}
				rowKey='seq'
				columns={columns}
				dataSource={rows}
				pagination={{ pageSize: 10, showSizeChanger: false, showTotal: (total) => `${total} ${t('recent')}` }}
			/>
		</>
	);
};

export default LogTable;
