import PageHeader from '@/components/PageHeader';
import { useIntl } from '@umijs/max';
import React, { useEffect } from 'react';

/** Portal pages are outside the lab layout, so each one sets its own document title. */
const PortalPage: React.FC<React.PropsWithChildren<{ id: string; extra?: React.ReactNode }>> = ({
	id,
	extra,
	children,
}) => {
	const intl = useIntl();
	const title = intl.formatMessage({ id: `${id}.title` });

	useEffect(() => {
		document.title = `${title} - CampusFlow`;
	}, [title]);

	return (
		<>
			<PageHeader id={id} extra={extra} />
			{children}
		</>
	);
};

export default PortalPage;
