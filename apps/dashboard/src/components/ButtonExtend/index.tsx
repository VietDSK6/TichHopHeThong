import { Button, Tooltip, type ButtonProps } from 'antd';
import React from 'react';

export interface ButtonExtendProps extends ButtonProps {
	tooltip?: React.ReactNode;
}

/** Button with an explanatory tooltip. */
const ButtonExtend: React.FC<ButtonExtendProps> = ({ tooltip, children, ...rest }) => (
	<Tooltip title={tooltip}>
		<Button {...rest}>{children}</Button>
	</Tooltip>
);

export default ButtonExtend;
