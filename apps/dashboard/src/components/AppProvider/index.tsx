import { primaryColor } from '@/services/base/constant';
import { getIntl, getLocale } from '@umijs/max';
import { App, ConfigProvider } from 'antd';
import { useEffect, type PropsWithChildren } from 'react';

/** Theme for the whole app: light, 4px radius, dense tables. */
const AppProvider = ({ children }: PropsWithChildren) => {
	const locale = getLocale();

	useEffect(() => {
		document.documentElement.lang = locale.slice(0, 2);
	}, [locale]);

	return (
		<ConfigProvider
			theme={{
				token: {
					borderRadius: 4,
					colorPrimary: primaryColor,
					colorLink: primaryColor,
					colorInfo: primaryColor,
					// Darker than the defaults: state and help text must be readable on a projector.
					colorSuccess: '#237804',
					colorWarning: '#874d00',
					colorError: '#a8071a',
					colorSuccessBg: '#f6ffed',
					colorSuccessBorder: '#b7eb8f',
					colorWarningBg: '#fffbe6',
					colorWarningBorder: '#ffe58f',
					colorErrorBg: '#fff1f0',
					colorErrorBorder: '#ffa39e',
					colorTextDescription: '#595959',
					colorTextPlaceholder: '#6b6b6b',
				},
				components: {
					Table: {
						borderColor: '#e8e8e8',
						headerBg: '#f8f8f8',
						cellPaddingBlock: 8,
						cellPaddingInline: 8,
						cellPaddingBlockSM: 4,
						cellPaddingInlineSM: 6,
					},
				},
			}}
		>
			<App>
				<a className='skip-link visually-hidden' href='#content'>
					{getIntl().formatMessage({ id: 'global.skip' })}
				</a>
				{children}
			</App>
		</ConfigProvider>
	);
};

export default AppProvider;
