import { checkSession, getManager } from '@/utils/auth';
import type { User } from 'oidc-client-ts';
import { useEffect, useState } from 'react';

const asStrings = (value: unknown): string[] =>
	Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

/** Who is signed in. For showing and routing only: every API checks the token itself. */
export default () => {
	const [user, setUser] = useState<User | null>();

	useEffect(() => {
		const manager = getManager();
		if (!manager) return undefined;
		manager.getUser().then(setUser, () => setUser(null));
		const loaded = (next: User) => setUser(next);
		const unloaded = () => setUser(null);
		manager.events.addUserLoaded(loaded);
		manager.events.addUserUnloaded(unloaded);
		const check = () => {
			if (document.visibilityState === 'visible') void checkSession();
		};
		check();
		document.addEventListener('visibilitychange', check);
		return () => {
			document.removeEventListener('visibilitychange', check);
			manager.events.removeUserLoaded(loaded);
			manager.events.removeUserUnloaded(unloaded);
		};
	}, []);

	const profile = user?.profile;
	return {
		/** undefined while unknown, null when nobody is signed in. */
		user,
		username: typeof profile?.preferred_username === 'string' ? profile.preferred_username : undefined,
		roles: asStrings(profile?.['roles']),
		studentId: typeof profile?.['student_id'] === 'string' ? profile['student_id'] : '',
	};
};
