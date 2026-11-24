import PageCard from '@/components/PageCard';
import { getSite } from '@/utils/auth';
import { BankOutlined, BarChartOutlined, ExperimentOutlined, ReadOutlined } from '@ant-design/icons';
import { Navigate, SelectLang, useIntl } from '@umijs/max';
import { Alert, Button, Col, Row } from 'antd';
import React, { useEffect } from 'react';
import '../Portal/components/portal.less';

const ICON: Record<Site.TPortal, React.ReactNode> = {
	student: <ReadOutlined />,
	finance: <BankOutlined />,
	training: <BarChartOutlined />,
	lab: <ExperimentOutlined />,
};
const ORDER: Site.TPortal[] = ['student', 'finance', 'training', 'lab'];

/** Public list of the portals, on the lab's origin. Elsewhere "/" is the portal itself. */
const HomePage = () => {
	const intl = useIntl();
	const site = getSite();
	const t = (id: string) => intl.formatMessage({ id: `home.${id}` });

	useEffect(() => {
		document.title = 'CampusFlow';
	}, []);

	if (site.portal !== 'lab') return <Navigate to={`/portal/${site.portal}`} replace />;

	return (
		<div className='portal-root'>
			<header className='portal-header'>
				<span className='app-title' style={{ flex: 1 }}>
					CampusFlow
				</span>
				<SelectLang />
			</header>
			<main className='portal-main'>
				<h1 id='content' tabIndex={-1} style={{ fontSize: 24, marginTop: 8 }}>
					{t('title')}
				</h1>
				<p>{t('description')}</p>
				<Row gutter={[12, 12]}>
					{ORDER.map((id) => {
						const portal = site.portals.find((item) => item.id === id);
						if (!portal) return null;
						const name = intl.formatMessage({ id: `site.${id}` });
						return (
							<Col span={24} sm={12} lg={6} key={id}>
								<PageCard
									title={
										<>
											<span aria-hidden='true'>{ICON[id]}</span> {name}
										</>
									}
								>
									<p>{t(`${id}.text`)}</p>
									<Button type='primary' block href={id === 'lab' ? '/dashboard' : portal.url}>
										{t('open')} {name}
									</Button>
								</PageCard>
							</Col>
						);
					})}
				</Row>
				<Alert type='info' showIcon style={{ marginTop: 12 }} message={t('notice')} />
			</main>
		</div>
	);
};

export default HomePage;
