import { usePolling } from '@/hooks/usePolling';
import { getStatus } from '@/services/Portal';

/** Is the integration behind the portal working? */
export default () => {
	const { data, failed } = usePolling(getStatus, 4_000);
	return { status: failed ? undefined : data, apiDown: failed };
};
