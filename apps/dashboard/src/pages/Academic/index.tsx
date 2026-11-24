import PageCard from '@/components/PageCard';
import PageHeader from '@/components/PageHeader';
import { useRunStream } from '@/hooks/useRunStream';
import { useLab } from '@/hooks/useLab';
import EventInspector from '@/pages/Lab/components/EventInspector';
import EventTable from '@/pages/Lab/components/EventTable';
import RunMetrics from '@/pages/Lab/components/RunMetrics';
import { getCourses, getStudents } from '@/services/Academic';
import { postRun, startRun } from '@/services/Run';
import { COUNT_OPTIONS } from '@/services/Run/constant';
import { useIntl, useModel } from '@umijs/max';
import { Button, Col, Empty, Form, Radio, Row, Segmented, Select } from 'antd';
import { useEffect, useState } from 'react';

interface IForm {
	lab: Base.TLab;
	mode: 'single' | 'batch';
	studentId?: string;
	courseId?: string;
	count: number;
}

const AcademicPage = () => {
	const intl = useIntl();
	const { select } = useModel('run');
	const { health, apiDown } = useModel('health');
	const [form] = Form.useForm<IForm>();
	const mode = Form.useWatch('mode', form) ?? 'single';
	const [students, setStudents] = useState<Academic.IStudent[]>([]);
	const [courses, setCourses] = useState<Academic.ICourse[]>([]);
	const [submitting, setSubmitting] = useState(false);
	const [run, setRun] = useState<{ lab: Base.TLab; runId: string }>();
	const [eventId, setEventId] = useState<string>();
	const { summary, stale } = useRunStream(run?.runId);
	const live = useLab(run?.lab ?? 'mq', !!run);
	const t = (id: string) => intl.formatMessage({ id: `academic.${id}` });
	const blocked = apiDown || health?.brokerManagement === 'unreachable' || health?.academic === 'unreachable';

	useEffect(() => {
		getStudents().then(setStudents, () => undefined);
		getCourses().then(setCourses, () => undefined);
	}, []);

	const onFinish = async ({ lab, mode: kind, studentId, courseId, count }: IForm) => {
		setSubmitting(true);
		try {
			const single = kind === 'single' && studentId && courseId;
			const { runId } = await postRun({
				lab,
				delayMs: 0,
				count: single ? 1 : count,
				...(single ? { selection: { studentId, courseId } } : {}),
				clientRequestId: crypto.randomUUID(),
			});
			await startRun(runId);
			setRun({ lab, runId });
			select(lab, runId);
		} catch {
			// The HTTP layer already showed the API's reason.
		} finally {
			setSubmitting(false);
		}
	};

	// A validator instead of `required: true`: antd would put aria-required on an element
	// where it is not allowed.
	const required = [
		{
			validator: (_: unknown, value?: string) => (value ? Promise.resolve() : Promise.reject(new Error(t('required')))),
		},
	];

	return (
		<>
			<PageHeader id='academic' />
			<Row gutter={[12, 12]}>
				<Col span={24} lg={9}>
					<PageCard title={t('form')}>
						<Form
							form={form}
							layout='vertical'
							initialValues={{ lab: 'mq', mode: 'single', count: 10 }}
							onFinish={(values) => void onFinish(values)}
						>
							<Form.Item name='lab' label={t('lab')}>
								<Radio.Group
									options={(['mq', 'pubsub'] as const).map((lab) => ({
										value: lab,
										label: intl.formatMessage({ id: `lab.${lab}.title` }),
									}))}
								/>
							</Form.Item>
							<Form.Item name='mode' label={t('mode')}>
								<Segmented options={(['single', 'batch'] as const).map((value) => ({ value, label: t(value) }))} />
							</Form.Item>
							{mode === 'single' ? (
								<>
									<Form.Item name='studentId' label={t('student')} rules={required}>
										<Select
											showSearch
											optionFilterProp='label'
											options={students.map((s) => ({
												value: s.studentId,
												label: `${s.studentId} · ${s.displayName}`,
											}))}
										/>
									</Form.Item>
									<Form.Item name='courseId' label={t('course')} rules={required}>
										<Select
											showSearch
											optionFilterProp='label'
											options={courses.map((c) => ({
												value: c.courseId,
												label: `${c.courseId} · ${c.title} (${c.credits} ${t('credits')})`,
											}))}
										/>
									</Form.Item>
								</>
							) : (
								<Form.Item name='count' label={t('count')} extra={t('batchHint')}>
									<Select options={COUNT_OPTIONS.map((value) => ({ value, label: value }))} />
								</Form.Item>
							)}
							<Button type='primary' htmlType='submit' loading={submitting} disabled={blocked}>
								{t('submit')}
							</Button>
						</Form>
					</PageCard>
				</Col>
				<Col span={24} lg={15}>
					<PageCard title={t('result')}>
						{run && summary ? (
							<>
								<RunMetrics summary={summary} topology={live.topology} stale={stale} />
								<div style={{ marginTop: 12 }}>
									<EventTable
										runId={run.runId}
										destinations={summary.expectedDestinations.length}
										version={`${summary.state}/${summary.confirmedEvents}/${summary.successfulOutcomes}`}
										onSelect={setEventId}
									/>
								</div>
								<EventInspector runId={run.runId} eventId={eventId} onClose={() => setEventId(undefined)} />
							</>
						) : (
							<Empty description={t('noResult')} />
						)}
					</PageCard>
				</Col>
			</Row>
		</>
	);
};

export default AcademicPage;
