import { Card, type CardProps } from 'antd';
import React from 'react';

interface PageCardProps extends Omit<CardProps, 'title'> {
	/** Rendered as a real h2, so the page keeps a heading outline. */
	title?: React.ReactNode;
}

const PageCard: React.FC<PageCardProps> = ({ title, children, style, ...rest }) => (
	<Card
		{...rest}
		size='small'
		variant='outlined'
		style={{ height: '100%', ...style }}
		title={title ? <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{title}</h2> : undefined}
	>
		{children}
	</Card>
);

export default PageCard;
