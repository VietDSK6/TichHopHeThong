import { HomeOutlined } from '@ant-design/icons';
import { history, SelectLang, useIntl, useModel } from '@umijs/max';
import { Badge, Button, Space } from 'antd';

const RightContent = () => {
	const intl = useIntl();
	const { health, apiDown } = useModel('health');
	const brokerOk = !apiDown && health?.brokerManagement === 'ok';
	const known = apiDown || health !== undefined;
	return (
		<Space size='middle' style={{ paddingInline: 8 }}>
			<Badge
				status={!known ? 'default' : brokerOk ? 'success' : 'error'}
				text={intl.formatMessage({
					id: !known ? 'global.broker.unknown' : brokerOk ? 'global.broker.ok' : 'global.broker.down',
				})}
			/>
			<Button icon={<HomeOutlined />} onClick={() => history.push('/portal')}>
				{intl.formatMessage({ id: 'global.portal' })}
			</Button>
			<SelectLang />
		</Space>
	);
};

export default RightContent;
