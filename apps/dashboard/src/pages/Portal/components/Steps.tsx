import { stepOf, type TStep } from '@/utils/portal';
import { CheckCircleOutlined, ClockCircleOutlined, QuestionCircleOutlined, SyncOutlined } from '@ant-design/icons';
import { useIntl } from '@umijs/max';
import { Tag } from 'antd';
import React from 'react';
import './portal.less';

const LOOK: Record<TStep, { color: string; icon: React.ReactNode }> = {
	done: { color: 'success', icon: <CheckCircleOutlined /> },
	queued: { color: 'warning', icon: <ClockCircleOutlined /> },
	processing: { color: 'processing', icon: <SyncOutlined /> },
	unavailable: { color: 'default', icon: <QuestionCircleOutlined /> },
};

/** Where one enrollment is: the student's action, then each application on its own. */
const Steps: React.FC<{ enrollment: Portal.IEnrollment; overview: Portal.IOverview }> = ({ enrollment, overview }) => {
	const intl = useIntl();
	const fees = overview.fees.available
		? { available: true as const, data: overview.fees.data.items }
		: { available: false as const };
	const steps: [string, TStep][] = [
		['academic', 'done'],
		['finance', stepOf(enrollment, fees)],
		['notification', stepOf(enrollment, overview.notifications)],
		['lms', stepOf(enrollment, overview.lms)],
	];
	return (
		<ol className='portal-steps'>
			{steps.map(([id, step]) => (
				<li key={id}>
					<span>{intl.formatMessage({ id: `portal.step.${id}` })}</span>
					<Tag color={LOOK[step].color} icon={LOOK[step].icon}>
						{intl.formatMessage({ id: `portal.state.${step}` })}
					</Tag>
				</li>
			))}
		</ol>
	);
};

export default Steps;
