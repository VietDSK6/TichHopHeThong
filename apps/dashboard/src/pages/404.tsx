import { history, useIntl } from '@umijs/max';
import { Button, Result } from 'antd';

const NotFound = () => {
	const intl = useIntl();
	return (
		<Result
			status='404'
			title={<h1 id='content'>404</h1>}
			subTitle={intl.formatMessage({ id: 'global.notFound' })}
			extra={<Button onClick={() => history.push('/dashboard')}>{intl.formatMessage({ id: 'menu.Dashboard' })}</Button>}
		/>
	);
};

export default NotFound;
