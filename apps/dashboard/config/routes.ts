export default [
	{ path: '/', redirect: '/dashboard' },
	{ path: '/dashboard', name: 'Dashboard', icon: 'HomeOutlined', component: 'Dashboard' },
	{ path: '/academic', name: 'Academic', icon: 'SolutionOutlined', component: 'Academic' },
	{ path: '/mq', name: 'MessageQueue', icon: 'PartitionOutlined', component: 'Lab/MessageQueue' },
	{ path: '/pubsub', name: 'PubSub', icon: 'DeploymentUnitOutlined', component: 'Lab/PubSub' },
	{ path: '/events', name: 'EventExplorer', icon: 'FileSearchOutlined', component: 'EventExplorer' },
	{ path: '/faults', name: 'FaultSimulation', icon: 'ThunderboltOutlined', component: 'FaultSimulation' },
	{ path: '/*', component: '404' },
];
