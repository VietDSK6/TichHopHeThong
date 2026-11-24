import { usePolling } from '@/hooks/usePolling';
import { getHealth } from '@/services/Lab';
import { getSite } from '@/utils/auth';

/** Shared by the header indicator and the offline banner of the lab; other portals have no lab API. */
export default () => {
	const { data, failed } = usePolling(getHealth, 3_000, getSite().portal === 'lab');
	return { health: failed ? undefined : data, apiDown: failed };
};
