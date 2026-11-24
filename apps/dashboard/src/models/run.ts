import { getRuns } from '@/services/Run';
import { useCallback, useState } from 'react';

/** Recent runs and the run currently shown, per lab, kept while moving between pages. */
export default () => {
	const [danhSach, setDanhSach] = useState<Record<Base.TLab, Run.IRecord[]>>({ mq: [], pubsub: [] });
	const [selected, setSelected] = useState<Record<Base.TLab, string | undefined>>({
		mq: undefined,
		pubsub: undefined,
	});

	const getModel = useCallback(async (lab: Base.TLab) => {
		const items = await getRuns(lab);
		setDanhSach((old) => ({ ...old, [lab]: items }));
		setSelected((old) => (old[lab] ? old : { ...old, [lab]: items.find((run) => run.startedAt)?.runId }));
		return items;
	}, []);

	const select = useCallback((lab: Base.TLab, runId: string | undefined) => {
		setSelected((old) => ({ ...old, [lab]: runId }));
	}, []);

	return { danhSach, selected, select, getModel };
};
