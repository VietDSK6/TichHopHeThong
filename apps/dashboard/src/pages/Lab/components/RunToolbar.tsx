import ButtonExtend from '@/components/ButtonExtend';
import { cancelRun, exportUrl, postRun, retryPublications, startRun } from '@/services/Run';
import { COUNT_OPTIONS, DELAY_OPTIONS, isActive, RETRYABLE_STATES } from '@/services/Run/constant';
import { download } from '@/utils/download';
import { DownloadOutlined, PlayCircleOutlined, RedoOutlined, StopOutlined } from '@ant-design/icons';
import { useIntl, useModel } from '@umijs/max';
import { AutoComplete, Button, Dropdown, Flex, Form, Popconfirm, Select } from 'antd';
import React, { useId, useEffect, useState } from 'react';

interface IProps {
	lab: Base.TLab;
	summary: Run.ISummary | undefined;
}

const RunToolbar: React.FC<IProps> = ({ lab, summary }) => {
	const intl = useIntl();
	const fieldId = useId();
	const { danhSach, selected, select, getModel } = useModel('run');
	const { health, apiDown } = useModel('health');
	const [form] = Form.useForm<{ count: string; delayMs: number }>();
	const [submitting, setSubmitting] = useState<string>();
	const t = (id: string) => intl.formatMessage({ id: `run.${id}` });
	const runId = selected[lab];
	const active = isActive(summary?.state);
	const brokerDown = apiDown || health?.brokerManagement === 'unreachable' || health?.academic === 'unreachable';

	useEffect(() => {
		void getModel(lab).catch(() => undefined);
	}, [lab, getModel, summary?.state]);

	const act = async (name: string, work: () => Promise<unknown>) => {
		setSubmitting(name);
		try {
			await work();
			await getModel(lab);
		} catch {
			// The HTTP layer already showed the API's reason.
		} finally {
			setSubmitting(undefined);
		}
	};

	const onFinish = ({ count, delayMs }: { count: string; delayMs: number }) =>
		act('start', async () => {
			const created = await postRun({ lab, count: Number(count), delayMs, clientRequestId: crypto.randomUUID() });
			select(lab, created.runId);
			await startRun(created.runId);
		});

	const canRetry =
		!!summary && RETRYABLE_STATES.includes(summary.state) && summary.failedPublishes + summary.unknownPublishes > 0;

	return (
		<Form
			form={form}
			layout='vertical'
			initialValues={{ count: '100', delayMs: lab === 'mq' ? 300 : 0 }}
			onFinish={(values) => void onFinish(values)}
		>
			<Flex gap={8} wrap align='end'>
				<Form.Item
					name='count'
					label={t('count')}
					style={{ flex: '0 1 110px', marginBottom: 8 }}
					rules={[
						{
							validator: (_, value) => {
								const n = Number(value);
								return Number.isInteger(n) && n >= 1 && n <= 1000
									? Promise.resolve()
									: Promise.reject(new Error(t('countInvalid')));
							},
						},
					]}
				>
					<AutoComplete options={COUNT_OPTIONS.map((value) => ({ value: String(value) }))} />
				</Form.Item>
				<Form.Item name='delayMs' label={t('delay')} style={{ flex: '0 1 150px', marginBottom: 8 }}>
					<Select options={DELAY_OPTIONS.map((value) => ({ value, label: `${value} ms` }))} />
				</Form.Item>
				<Form.Item style={{ marginBottom: 8 }}>
					<ButtonExtend
						type='primary'
						htmlType='submit'
						icon={<PlayCircleOutlined />}
						loading={submitting === 'start'}
						disabled={active || brokerDown}
						tooltip={active ? t('busy') : brokerDown ? t('brokerDown') : undefined}
					>
						{t('start')}
					</ButtonExtend>
				</Form.Item>
				{active && runId && (
					<Form.Item style={{ marginBottom: 8 }}>
						<Popconfirm title={t('cancelConfirm')} onConfirm={() => act('cancel', () => cancelRun(runId))}>
							<Button danger icon={<StopOutlined />} loading={submitting === 'cancel'}>
								{t('cancel')}
							</Button>
						</Popconfirm>
					</Form.Item>
				)}
				{canRetry && runId && (
					<Form.Item style={{ marginBottom: 8 }}>
						<ButtonExtend
							icon={<RedoOutlined />}
							loading={submitting === 'retry'}
							disabled={brokerDown}
							tooltip={t('retryHint')}
							onClick={() => void act('retry', () => retryPublications(runId))}
						>
							{t('retry')}
						</ButtonExtend>
					</Form.Item>
				)}
				<Form.Item label={t('select')} htmlFor={`${fieldId}-run`} style={{ flex: '1 1 320px', marginBottom: 8 }}>
					<Select
						id={`${fieldId}-run`}
						value={runId}
						placeholder={t('none')}
						onChange={(value: string) => select(lab, value)}
						options={danhSach[lab]
							.filter((run) => run.startedAt !== null || run.runId === runId)
							.map((run) => ({
								value: run.runId,
								label: `${run.runId.slice(0, 8)} · ${run.config.count} ${t('events')} · ${intl.formatMessage({
									id: `state.run.${run.state}`,
								})} · ${new Date(run.createdAt).toLocaleTimeString('en-GB')}`,
							}))}
					/>
				</Form.Item>
				{runId && summary?.startedAt && (
					<Form.Item style={{ marginBottom: 8 }}>
						<Dropdown
							menu={{
								items: (['json', 'csv'] as const).map((format) => ({
									key: format,
									label: `${t('export')} ${format.toUpperCase()}`,
									onClick: () => void download(exportUrl(runId, format)),
								})),
							}}
						>
							<Button icon={<DownloadOutlined />}>{t('export')}</Button>
						</Dropdown>
					</Form.Item>
				)}
			</Flex>
		</Form>
	);
};

export default RunToolbar;
