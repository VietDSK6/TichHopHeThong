import { Col, Row } from 'antd';
import React from 'react';
import './style.less';

export interface StatisticsItem {
	title: React.ReactNode;
	value: React.ReactNode;
	/** What the number means or where it comes from. */
	note?: React.ReactNode;
	tone?: 'default' | 'success' | 'warning' | 'error';
}

const StatisticsCard: React.FC<{ data: StatisticsItem[] }> = ({ data }) => (
	<Row gutter={[8, 8]}>
		{data.map((item, index) => (
			<Col key={index} flex='1 1 150px'>
				<div className={`statistics-item ${item.tone ?? 'default'}`}>
					<div className='label'>{item.title}</div>
					<div className='value'>{item.value}</div>
					{item.note && <div className='note'>{item.note}</div>}
				</div>
			</Col>
		))}
	</Row>
);

export default StatisticsCard;
