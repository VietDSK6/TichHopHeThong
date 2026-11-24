import { PUBLISH_STATE_COLOR, RUN_STATE_COLOR } from '@/services/Run/constant';
import { SERVICE_STATE_COLOR, type TServiceState } from '@/services/Lab/constant';
import {
	CheckCircleOutlined,
	ClockCircleOutlined,
	CloseCircleOutlined,
	ExclamationCircleOutlined,
	MinusCircleOutlined,
	SyncOutlined,
} from '@ant-design/icons';
import { useIntl } from '@umijs/max';
import { Tag } from 'antd';
import React from 'react';

const ICONS: Record<string, React.ReactNode> = {
	success: <CheckCircleOutlined />,
	processing: <SyncOutlined />,
	warning: <ClockCircleOutlined />,
	error: <CloseCircleOutlined />,
	default: <MinusCircleOutlined />,
	unknown: <ExclamationCircleOutlined />,
};

type Props =
	| { kind: 'run'; value: Run.TState }
	| { kind: 'publish'; value: Run.TPublishState }
	| { kind: 'service'; value: TServiceState };

/** Every state is icon + text + color, never color alone. */
const StatusTag: React.FC<Props> = (props) => {
	const intl = useIntl();
	const color =
		props.kind === 'run'
			? RUN_STATE_COLOR[props.value]
			: props.kind === 'publish'
				? PUBLISH_STATE_COLOR[props.value]
				: SERVICE_STATE_COLOR[props.value];
	return (
		<Tag color={color} icon={ICONS[props.value === 'unknown' ? 'unknown' : color]}>
			{intl.formatMessage({ id: `state.${props.kind}.${props.value}` })}
		</Tag>
	);
};

export default StatusTag;
