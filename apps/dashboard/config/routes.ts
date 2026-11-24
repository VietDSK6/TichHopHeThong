export default [
	{ path: '/', layout: false, component: 'Home' },
	{ path: '/auth/callback', layout: false, component: 'Auth/Callback' },
	{
		path: '/portal',
		layout: false,
		component: 'Portal/Layout',
		routes: [
			{ path: 'student', component: 'Portal/Student' },
			{ path: 'student/register', component: 'Portal/Student/Register' },
			{ path: 'student/notifications', component: 'Portal/Student/Notifications' },
			{ path: 'finance', component: 'Portal/Office/Finance' },
			{ path: 'training', component: 'Portal/Office/Training' },
		],
	},
	{ path: '/dashboard', name: 'Dashboard', icon: 'HomeOutlined', component: 'Dashboard' },
	{ path: '/academic', name: 'Academic', icon: 'SolutionOutlined', component: 'Academic' },
	{ path: '/mq', name: 'MessageQueue', icon: 'PartitionOutlined', component: 'Lab/MessageQueue' },
	{ path: '/pubsub', name: 'PubSub', icon: 'DeploymentUnitOutlined', component: 'Lab/PubSub' },
	{ path: '/events', name: 'EventExplorer', icon: 'FileSearchOutlined', component: 'EventExplorer' },
	{ path: '/faults', name: 'FaultSimulation', icon: 'ThunderboltOutlined', component: 'FaultSimulation' },
	{ path: '/compare', name: 'Comparison', icon: 'BarChartOutlined', component: 'Comparison' },
	{ path: '/*', component: '404' },
];
