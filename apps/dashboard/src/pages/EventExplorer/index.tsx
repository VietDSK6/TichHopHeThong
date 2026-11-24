import PageCard from '@/components/PageCard';
import PageHeader from '@/components/PageHeader';
import { usePolling } from '@/hooks/usePolling';
import EventInspector from '@/pages/Lab/components/EventInspector';
import EventTable from '@/pages/Lab/components/EventTable';
import { getRun, getRuns } from '@/services/Run';
import { useIntl, useSearchParams } from '@umijs/max';
import { Empty, Form, Select } from 'antd';
import { useId, useState } from 'react';

const EventExplorerPage = () => {
	const intl = useIntl();
	const fieldId = useId();
	// The run is in the URL, so a view can be reloaded or shared with a teammate.
	const [params, setParams] = useSearchParams();
	const runId = params.get('run') ?? undefined;
	const [eventId, setEventId] = useState<string>();
	const runs = usePolling(() => getRuns(), 5_000);
	const summary = usePolling(() => getRun(runId ?? ''), 2_000, !!runId);
	const t = (id: string) => intl.formatMessage({ id: `explorer.${id}` });
	const current = summary.data?.runId === runId ? summary.data : undefined;

	return (
		<>
			<PageHeader id='explorer' />
			<PageCard title={t('events')}>
				<Form layout='vertical'>
					<Form.Item label={t('run')} htmlFor={`${fieldId}-run`}>
						<Select
							id={`${fieldId}-run`}
							showSearch
							optionFilterProp='label'
							value={runId}
							placeholder={t('selectRun')}
							onChange={(value: string) => setParams({ run: value })}
							options={(runs.data ?? [])
								.filter((run) => run.startedAt !== null)
								.map((run) => ({
									value: run.runId,
									label: `${run.runId} · ${intl.formatMessage({ id: `lab.${run.lab}.title` })} · ${
										run.config.count
									} · ${intl.formatMessage({ id: `state.run.${run.state}` })}`,
								}))}
						/>
					</Form.Item>
				</Form>
				{runId && current ? (
					<EventTable
						runId={runId}
						destinations={current.expectedDestinations.length}
						version={`${current.state}/${current.confirmedEvents}/${current.successfulOutcomes}`}
						onSelect={setEventId}
					/>
				) : (
					<Empty description={t('selectRun')} />
				)}
				{runId && <EventInspector runId={runId} eventId={eventId} onClose={() => setEventId(undefined)} />}
			</PageCard>
		</>
	);
};

export default EventExplorerPage;
