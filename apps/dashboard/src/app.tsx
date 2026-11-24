import AppProvider from '@/components/AppProvider';
import AuthGate from '@/components/AuthGate';
import ErrorBoundary from '@/components/ErrorBoundary';
import RightContent from '@/components/RightContent';
import StaleBanner from '@/components/StaleBanner';
import { getSite, initSite } from '@/utils/auth';
import '@ant-design/v5-patch-for-react-19';
import { history, type RunTimeLayoutConfig } from '@umijs/max';
import type React from 'react';
import defaultSettings from '../config/defaultSettings';
import './styles/global.less';

/** Which portal this is decides everything else, so it is known before the first render. */
export function render(oldRender: () => void) {
	initSite().then(oldRender, () => {
		document.body.textContent = 'CampusFlow: không tải được cấu hình. Kiểm tra dịch vụ rồi tải lại trang.';
	});
}

export function rootContainer(container: React.ReactNode) {
	return <AppProvider>{container}</AppProvider>;
}

export const layout: RunTimeLayoutConfig = () => ({
	...defaultSettings,
	// The default header title is an h1; each page has its own.
	headerTitleRender: () => <span className='app-title'>CampusFlow</span>,
	token: { pageContainer: { paddingBlockPageContainerContent: 0, paddingInlinePageContainerContent: 0 } },
	rightContentRender: () => <RightContent />,
	disableContentMargin: true,
	footerRender: false,
	menuItemRender: (item, dom) => (
		<a
			href={item.path}
			onClick={(event) => {
				event.preventDefault();
				history.push(item.path ?? '/');
			}}
		>
			{dom}
		</a>
	),
	// Lab pages exist only on the lab's origin.
	onPageChange: () => {
		if (getSite().portal !== 'lab') history.replace('/');
	},
	childrenRender: (dom) =>
		getSite().portal !== 'lab' ? null : (
			<ErrorBoundary>
				<div className='page-content'>
					<AuthGate>
						<StaleBanner />
						{dom}
					</AuthGate>
				</div>
			</ErrorBoundary>
		),
});
