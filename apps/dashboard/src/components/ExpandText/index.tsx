import { Typography } from 'antd';
import React from 'react';

/** Monospace ID, shortened on screen, copied in full. */
const ExpandText: React.FC<{ value: string; short?: boolean }> = ({ value, short = true }) => (
	<Typography.Text className='mono' copyable={{ text: value, tooltips: [value, value] }}>
		{short ? value.slice(0, 8) : value}
	</Typography.Text>
);

export default ExpandText;
