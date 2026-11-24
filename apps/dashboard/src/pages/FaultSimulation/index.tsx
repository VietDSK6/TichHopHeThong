import PageCard from '@/components/PageCard';
import PageHeader from '@/components/PageHeader';
import { useIntl } from '@umijs/max';
import { Alert, Col, Row, Typography } from 'antd';
import { useLab } from '@/hooks/useLab';
import TopologyGraph from '@/pages/Lab/components/TopologyGraph';
import LabFaults from './components/LabFaults';

const COMMANDS = [
	['stop', 'docker compose stop notification'],
	['start', 'docker compose start notification'],
	['kill', 'docker compose kill finance-worker-1 && docker compose start finance-worker-1'],
	['broker', 'docker compose stop rabbitmq && docker compose start rabbitmq'],
	['lms', 'docker compose --profile lms up -d --build --no-deps lms'],
] as const;

const FaultSimulationPage = () => {
	const intl = useIntl();
	const campus = useLab('campus');
	const t = (id: string) => intl.formatMessage({ id: `faults.${id}` });

	return (
		<>
			<PageHeader id='faults' />
			<Alert type='info' showIcon message={t('explain')} style={{ marginBottom: 12 }} />
			<Row gutter={[12, 12]}>
				<Col span={24} xxl={12}>
					<LabFaults lab='mq' />
				</Col>
				<Col span={24} xxl={12}>
					<LabFaults lab='pubsub' />
				</Col>
				<Col span={24} xxl={12}>
					<LabFaults lab='campus' />
				</Col>
				<Col span={24} xxl={12}>
					<PageCard title={t('campusTopology')}>
						<TopologyGraph topology={campus.topology} services={campus.services} />
					</PageCard>
				</Col>
				<Col span={24}>
					<PageCard title={t('cli')}>
						<p className='text-muted'>{t('cliHint')}</p>
						<ul style={{ paddingLeft: 18, margin: 0 }}>
							{COMMANDS.map(([id, command]) => (
								<li key={id}>
									{t(`command.${id}`)}:{' '}
									<Typography.Text code copyable>
										{command}
									</Typography.Text>
								</li>
							))}
						</ul>
					</PageCard>
				</Col>
			</Row>
		</>
	);
};

export default FaultSimulationPage;
