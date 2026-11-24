import AppSwitcher from '@/components/AppSwitcher';
import SignOutButton from '@/components/SignOutButton';
import { SelectLang, useIntl, useModel } from '@umijs/max';
import { Badge, Space } from 'antd';

const RightContent = () => {
	const intl = useIntl();
	const { health, apiDown } = useModel('health');
	const { user, username } = useModel('auth');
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
			{username && <span>{username}</span>}
			<AppSwitcher />
			{user && <SignOutButton />}
			<SelectLang />
		</Space>
	);
};

export default RightContent;
