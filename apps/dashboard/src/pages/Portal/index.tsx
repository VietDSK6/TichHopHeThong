import PageCard from '@/components/PageCard';
import { getStudents } from '@/services/Portal';
import { BankOutlined, BarChartOutlined, ReadOutlined } from '@ant-design/icons';
import { history, useIntl, useModel } from '@umijs/max';
import { Alert, Button, Col, Form, Row, Select } from 'antd';
import { useEffect, useId, useState } from 'react';
import PortalPage from './components/PortalPage';

const PortalHome = () => {
	const intl = useIntl();
	const fieldId = useId();
	const { role, choose } = useModel('portal');
	const [target, setTarget] = useState<string>();
	const [students, setStudents] = useState<Academic.IStudent[]>([]);
	const [studentId, setStudentId] = useState<string>();
	const t = (id: string) => intl.formatMessage({ id: `portal.home.${id}` });

	useEffect(() => {
		getStudents().then(setStudents, () => undefined);
	}, []);

	// Navigate only once the role is in place; otherwise the layout's guard sends us straight back.
	useEffect(() => {
		if (target && role) history.push(target);
	}, [target, role]);

	const enter = (next: Portal.TRole, path: string) => {
		choose(next);
		setTarget(path);
	};

	return (
		<PortalPage id='portal.home'>
			<Alert type='info' showIcon message={t('notice')} style={{ marginBottom: 12 }} />
			<Row gutter={[12, 12]}>
				<Col span={24} md={8}>
					<PageCard
						title={
							<>
								<ReadOutlined /> {t('student')}
							</>
						}
					>
						<p>{t('studentText')}</p>
						<Form layout='vertical'>
							<Form.Item label={t('who')} htmlFor={`${fieldId}-student`}>
								<Select
									id={`${fieldId}-student`}
									showSearch
									optionFilterProp='label'
									value={studentId}
									onChange={setStudentId}
									options={students.map((s) => ({ value: s.studentId, label: `${s.studentId} · ${s.displayName}` }))}
								/>
							</Form.Item>
							<Button
								type='primary'
								block
								disabled={!studentId}
								onClick={() => studentId && enter({ kind: 'student', studentId }, '/portal/student')}
							>
								{t('enterStudent')}
							</Button>
						</Form>
					</PageCard>
				</Col>
				<Col span={24} md={8}>
					<PageCard
						title={
							<>
								<BankOutlined /> {t('finance')}
							</>
						}
					>
						<p>{t('financeText')}</p>
						<Button block onClick={() => enter({ kind: 'finance' }, '/portal/finance')}>
							{t('enterFinance')}
						</Button>
					</PageCard>
				</Col>
				<Col span={24} md={8}>
					<PageCard
						title={
							<>
								<BarChartOutlined /> {t('training')}
							</>
						}
					>
						<p>{t('trainingText')}</p>
						<Button block onClick={() => enter({ kind: 'training' }, '/portal/training')}>
							{t('enterTraining')}
						</Button>
					</PageCard>
				</Col>
			</Row>
		</PortalPage>
	);
};

export default PortalHome;
