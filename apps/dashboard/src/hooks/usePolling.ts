import { useEffect, useRef, useState } from 'react';

/** Poll while the tab is visible. A failure keeps the last data but says that it failed. */
export function usePolling<T>(load: () => Promise<T>, intervalMs: number, enabled = true) {
	const [data, setData] = useState<T>();
	const [failed, setFailed] = useState(false);
	const [tick, setTick] = useState(0);
	const loadRef = useRef(load);
	loadRef.current = load;

	useEffect(() => {
		if (!enabled) return undefined;
		let active = true;
		let timer: number | undefined;
		const run = async () => {
			if (document.visibilityState === 'visible') {
				try {
					const value = await loadRef.current();
					if (!active) return;
					setData(value);
					setFailed(false);
				} catch {
					if (active) setFailed(true);
				}
			}
			if (active) timer = window.setTimeout(() => void run(), intervalMs);
		};
		void run();
		return () => {
			active = false;
			window.clearTimeout(timer);
		};
	}, [intervalMs, enabled, tick]);

	return { data, failed, reload: () => setTick((n) => n + 1) };
}
