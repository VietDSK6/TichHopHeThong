import { primaryColor } from '@/services/base/constant';
import type { ApexOptions } from 'apexcharts';
import React from 'react';
import Chart from 'react-apexcharts';

interface IProps {
	categories: string[];
	values: number[];
	seriesName: string;
	/** Says what the chart shows; also its accessible name. */
	caption: React.ReactNode;
}

/** One series of horizontal bars: one hue, values at the bar ends, so no legend is needed. */
const ColumnChart: React.FC<IProps> = ({ categories, values, seriesName, caption }) => {
	const options: ApexOptions = {
		chart: { toolbar: { show: false }, animations: { enabled: false }, fontFamily: 'inherit' },
		colors: [primaryColor],
		plotOptions: {
			bar: {
				horizontal: true,
				barHeight: '20px',
				borderRadius: 4,
				borderRadiusApplication: 'end',
				dataLabels: { position: 'top' },
			},
		},
		dataLabels: { enabled: true, textAnchor: 'start', offsetX: 24, style: { colors: ['#262626'], fontSize: '12px' } },
		legend: { show: false },
		grid: { borderColor: '#f0f0f0', strokeDashArray: 0, yaxis: { lines: { show: false } } },
		xaxis: { categories, labels: { style: { colors: '#595959' } } },
		// Headroom, so the value at the end of the longest bar has space.
		yaxis: {
			min: 0,
			max: (max: number) => Math.ceil(max * 1.2),
			forceNiceScale: true,
			labels: { style: { colors: '#262626' }, maxWidth: 200 },
		},
		tooltip: { y: { formatter: (value: number) => value.toLocaleString('en-US') } },
	};
	return (
		<figure>
			<figcaption className='text-muted'>{caption}</figcaption>
			<div aria-hidden='true'>
				<Chart
					type='bar'
					height={60 + categories.length * 40}
					options={options}
					series={[{ name: seriesName, data: values }]}
				/>
			</div>
		</figure>
	);
};

export default ColumnChart;
