import { getHealth } from '@/services/Lab';
import { usePolling } from '@/hooks/usePolling';

/** Shared by the header indicator and the offline banner. */
export default () => {
	const { data, failed } = usePolling(getHealth, 3_000);
	return { health: failed ? undefined : data, apiDown: failed };
};
