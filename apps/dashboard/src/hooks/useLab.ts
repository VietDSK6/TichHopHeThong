import { getServices, getTopology } from '@/services/Lab';
import { usePolling } from './usePolling';

/** Broker topology and service states of a lab, independent of any run. */
export function useLab(lab: Base.TEventLab, enabled = true) {
	const topology = usePolling(() => getTopology(lab), 2_000, enabled);
	const services = usePolling(() => getServices(lab), 2_000, enabled);
	return {
		topology: topology.data,
		services: services.data,
		failed: topology.failed || services.failed,
		reload: services.reload,
	};
}
