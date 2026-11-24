import ExpandText from '@/components/ExpandText';
import StatusTag from '@/components/StatusTag';
import TableBase from '@/components/Table';
import type { IColumn } from '@/components/Table/typing';
import { getEvents } from '@/services/Run';
import { PUBLISH_STATE_COLOR } from '@/services/Run/constant';
import { formatTime } from '@/utils/format';
import { useIntl } from '@umijs/max';
import { Button, Flex, Form, Input, Select } from 'antd';
import React, { useId, useEffect, useState } from 'react';

interface IProps {
	runId: string;
	destinations: number;
	/** Changes whenever the run made progress, so that the visible page is reloaded. */
	version: string;
	onSelect: (eventId: string) => void;
}

/** Server-side pages: 1000 events never sit in the browser at once. */
const EventTable: React.FC<IProps> = ({ runId, destinations, version, onSelect }) => {
	const intl = useIntl();
	const fieldId = useId();
	const [page, setPage] = useState(1);
	const [limit, setLimit] = useState(10);
	const [search, setSearch] = useState('');
	const [state, setState] = useState<Run.TPublishState>();
	const [outcome, setOutcome] = useState<'complete' | 'missing'>();
	const [data, setData] = useState<{ items: Run.IEvent[]; total: number }>({ items: [], total: 0 });
	const [loading, setLoading] = useState(false);

	useEffect(() => setPage(1), [runId, search, state, outcome]);

	useEffect(() => {
		let active = true;
		setLoading(true);
		getEvents(runId, { offset: (page - 1) * limit, limit, search: search || undefined, state, outcome })
			.then((result) => active && setData(result))
			.catch(() => undefined)
			.finally(() => active && setLoading(false));
		return () => {
			active = false;
		};
	}, [runId, page, limit, search, state, outcome, version]);

	const t = (id: string) => intl.formatMessage({ id: `events.${id}` });

	const columns: IColumn<Run.IEvent>[] = [
		{ title: t('eventId'), dataIndex: 'eventId', width: 130, render: (value: string) => <ExpandText value={value} /> },
		{
			title: t('publish'),
			dataIndex: 'publishState',
			width: 130,
			render: (value: Run.TPublishState) => <StatusTag kind='publish' value={value} />,
		},
		{ title: t('publishAttempts'), dataIndex: 'publishAttempts', width: 90, align: 'right' },
		{
			title: t('outcomes'),
			dataIndex: 'successfulOutcomes',
			width: 110,
			align: 'right',
			render: (value: number) => `${value}/${destinations}`,
		},
		{ title: t('occurredAt'), dataIndex: 'occurredAt', width: 180, render: formatTime },
		{
			title: t('action'),
			key: 'action',
			width: 90,
			render: (_, event) => (
				<Button
					type='link'
					size='small'
					aria-label={`${t('inspect')} ${event.eventId}`}
					onClick={() => onSelect(event.eventId)}
				>
					{t('inspect')}
				</Button>
			),
		},
	];

	return (
		<>
			<Form layout='vertical'>
				<Flex gap={8} wrap>
					<Form.Item label={t('search')} htmlFor={`${fieldId}-search`} style={{ flex: '1 1 220px', marginBottom: 8 }}>
						<Input.Search
							id={`${fieldId}-search`}
							allowClear
							maxLength={64}
							onSearch={(value) => setSearch(value.trim())}
						/>
					</Form.Item>
					<Form.Item label={t('publish')} htmlFor={`${fieldId}-publish`} style={{ flex: '0 1 160px', marginBottom: 8 }}>
						<Select
							id={`${fieldId}-publish`}
							allowClear
							value={state}
							onChange={setState}
							options={(Object.keys(PUBLISH_STATE_COLOR) as Run.TPublishState[]).map((value) => ({
								value,
								label: intl.formatMessage({ id: `state.publish.${value}` }),
							}))}
						/>
					</Form.Item>
					<Form.Item
						label={t('outcomes')}
						htmlFor={`${fieldId}-outcome`}
						style={{ flex: '0 1 160px', marginBottom: 8 }}
					>
						<Select
							id={`${fieldId}-outcome`}
							allowClear
							value={outcome}
							onChange={setOutcome}
							options={(['complete', 'missing'] as const).map((value) => ({ value, label: t(value) }))}
						/>
					</Form.Item>
				</Flex>
			</Form>
			<TableBase<Run.IEvent>
				name={t('table')}
				rowKey='eventId'
				columns={columns}
				dataSource={data.items}
				loading={loading && data.items.length === 0}
				pagination={{
					current: page,
					pageSize: limit,
					total: data.total,
					showSizeChanger: true,
					pageSizeOptions: [10, 20, 50, 100],
					showTotal: (total) => `${total} ${t('total')}`,
					onChange: (nextPage, nextLimit) => {
						setPage(nextPage);
						setLimit(nextLimit);
					},
				}}
			/>
		</>
	);
};

export default EventTable;
