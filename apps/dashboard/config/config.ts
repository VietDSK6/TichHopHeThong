import { defineConfig } from '@umijs/max';
import defaultSettings from './defaultSettings';
import routes from './routes';

export default defineConfig({
	title: 'CampusFlow',
	npmClient: 'pnpm',
	hash: true,
	mfsu: false,
	routes,
	antd: {},
	model: {},
	initialState: {},
	layout: { locale: true, ...defaultSettings },
	locale: { default: 'vi-VN', antd: true, baseNavigator: false },
	links: [{ rel: 'icon', href: 'data:,' }],
	// Development only; the built dashboard is served by demo-api on the same origin.
	// The SSO knows port 3000 only, so use compose.no-sso.yaml while developing the lab pages.
	proxy: Object.fromEntries(
		['/api', '/app-config.json'].map((path) => [path, { target: 'http://127.0.0.1:3000', changeOrigin: true }]),
	),
});
