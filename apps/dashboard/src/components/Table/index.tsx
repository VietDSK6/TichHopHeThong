import { Table, type TableProps } from 'antd';
import type { IColumn } from './typing';

interface IProps<T> extends Omit<TableProps<T>, 'columns' | 'title'> {
	/** Accessible name of the table and of its scroll area. */
	name: string;
	columns: IColumn<T>[];
}

/** Dense table that scrolls inside its own labelled, keyboard-reachable region. */
const TableBase = <T extends object>({ name, columns, pagination = false, ...rest }: IProps<T>) => (
	<div role='region' aria-label={name} tabIndex={0} style={{ overflowX: 'auto' }}>
		<Table<T>
			size='small'
			bordered
			{...rest}
			columns={columns}
			pagination={pagination}
			style={{ minWidth: columns.reduce((total, column) => total + column.width, 0) }}
		/>
	</div>
);

export default TableBase;
