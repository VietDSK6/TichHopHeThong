import ExpandText from '@/components/ExpandText';
import StatusTag from '@/components/StatusTag';
import { getEvent } from '@/services/Run';
import { formatMs, formatTime } from '@/utils/format';
import { CopyOutlined } from '@ant-design/icons';
import { useIntl } from '@umijs/max';
import { Alert, App, Button, Descriptions, Empty, Modal, Space, Spin, Tabs, Tag, Timeline } from 'antd';
import React, { useEffect, useState } from 'react';

interface IProps {
	runId: string;
	eventId: string | undefined;
	onClose: () => void;
}

const lastOf = (logs: Run.ILog[], stage: string) => logs.findLast((log) => log.stage === stage);

/** One event: confirmed, received, committed and ACK are separate facts with separate sources. */
const EventInspector: React.FC<IProps> = ({ runId, eventId, onClose }) => {
	const intl = useIntl();
	const { message } = App.useApp();
	const [detail, setDetail] = useState<Run.IEventDetail>();
	const [failed, setFailed] = useState(false);

	useEffect(() => {
		setDetail(undefined);
		setFailed(false);
		if (!eventId) return undefined;
		let active = true;
		const load = () =>
			getEvent(runId, eventId).then(
				(data) => active && setDetail(data),
				() => active && setFailed(true),
			);
		void load();
		// Logs arrive in batches, so a just-processed event completes while it is open.
		const timer = window.setInterval(() => void load(), 2_000);
		return () => {
			active = false;
			window.clearInterval(timer);
		};
	}, [runId, eventId]);

	const t = (id: string) => intl.formatMessage({ id: `inspector.${id}` });

	const destinationView = (record: Run.IEventDetail['records'][number]) => {
		const { destination } = record;
		const outcome = detail?.outcomes.find((item) => item.destination === destination);
		// Attempts of this destination: those of its committing worker, or of its service name.
		const logs = (detail?.logs ?? []).filter(
			(log) =>
				log.attemptId !== null &&
				(log.workerId === outcome?.workerId ||
					log.service.startsWith(destination) ||
					log.workerId?.startsWith(destination)),
		);
		const ack = lastOf(logs, 'ACK_SENT');
		const received = logs.find((log) => log.stage === 'RECEIVED');
		const occurredAt = detail?.event['occurredAt'];
		return (
			<Descriptions key={destination} size='small' bordered column={1} title={destination}>
				<Descriptions.Item label={t('received')}>{formatTime(received?.at)}</Descriptions.Item>
				<Descriptions.Item label={t('committed')}>
					{outcome ? (
						<Space wrap>
							{formatTime(outcome.committedAt)}
							<Tag>{outcome.workerId}</Tag>
							{typeof occurredAt === 'string' && formatMs(Date.parse(outcome.committedAt) - Date.parse(occurredAt))}
						</Space>
					) : (
						t('notObserved')
					)}
				</Descriptions.Item>
				<Descriptions.Item label={t('ack')}>{ack ? formatTime(ack.at) : t('notObserved')}</Descriptions.Item>
				<Descriptions.Item label={t('attempts')}>
					{logs.filter((log) => log.stage === 'RECEIVED').length}
				</Descriptions.Item>
				<Descriptions.Item label={t('record')}>
					{record.record ? (
						<pre className='mono' style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
							{JSON.stringify(record.record, null, 2)}
						</pre>
					) : (
						t(record.unreachable ? 'unreachable' : 'noRecord')
					)}
				</Descriptions.Item>
			</Descriptions>
		);
	};

	return (
		<Modal open={!!eventId} onCancel={onClose} footer={null} width={860} title={t('title')} destroyOnHidden>
			{failed && !detail && <Alert type='error' message={t('loadFailed')} />}
			{!detail && !failed && <Spin />}
			{detail && eventId && (
				<>
					<Space wrap style={{ marginBottom: 12 }}>
						<ExpandText value={eventId} short={false} />
						<StatusTag kind='publish' value={detail.publication.state} />
						<span className='text-muted'>
							{t('publishAttempts')}: {detail.publication.attempts}
						</span>
						{detail.publication.error && <Tag color='error'>{detail.publication.error}</Tag>}
					</Space>
					<Tabs
						items={[
							{
								key: 'destinations',
								label: t('destinations'),
								children: (
									<Space direction='vertical' size='large' style={{ width: '100%' }}>
										{detail.records.map(destinationView)}
									</Space>
								),
							},
							{
								key: 'timeline',
								label: t('timeline'),
								children: detail.logs.length ? (
									<Timeline
										items={detail.logs.map((log) => ({
											key: log.seq,
											children: (
												<>
													<b>{log.stage}</b> · {log.workerId ?? log.service} · {formatTime(log.at)}
													<div className='mono text-muted'>{JSON.stringify(log.details)}</div>
												</>
											),
										}))}
									/>
								) : (
									<Empty description={t('noLogs')} />
								),
							},
							{
								key: 'payload',
								label: 'JSON',
								children: (
									<>
										<Button
											icon={<CopyOutlined />}
											onClick={() =>
												void navigator.clipboard
													.writeText(JSON.stringify(detail.event, null, 2))
													.then(() => message.success(t('copied')))
											}
										>
											{t('copy')}
										</Button>
										<pre className='mono'>{JSON.stringify(detail.event, null, 2)}</pre>
									</>
								),
							},
						]}
					/>
				</>
			)}
		</Modal>
	);
};

export default EventInspector;
