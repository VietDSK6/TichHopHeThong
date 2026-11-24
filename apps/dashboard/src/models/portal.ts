import { useCallback, useState } from 'react';

const KEY = 'campusflow.role';

const read = (): Portal.TRole | undefined => {
	try {
		const value = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Portal.TRole | null;
		return value ?? undefined;
	} catch {
		return undefined;
	}
};

/** Role chosen on the portal's first page. A convenience of the demo, not access control. */
export default () => {
	const [role, setRole] = useState<Portal.TRole | undefined>(read);

	const choose = useCallback((next: Portal.TRole | undefined) => {
		setRole(next);
		try {
			if (next) sessionStorage.setItem(KEY, JSON.stringify(next));
			else sessionStorage.removeItem(KEY);
		} catch {
			// Storage may be blocked; the role then lasts until the page is reloaded.
		}
	}, []);

	return { role, choose };
};
