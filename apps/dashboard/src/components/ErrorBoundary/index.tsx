import { Button, Result } from 'antd';
import React from 'react';

class ErrorBoundary extends React.Component<React.PropsWithChildren, { error?: Error }> {
	override state: { error?: Error } = {};

	static getDerivedStateFromError(error: Error) {
		return { error };
	}

	override render() {
		if (!this.state.error) return this.props.children;
		return (
			<Result
				status='error'
				title='Something went wrong'
				subTitle={this.state.error.message}
				extra={<Button onClick={() => window.location.reload()}>Reload</Button>}
			/>
		);
	}
}

export default ErrorBoundary;
